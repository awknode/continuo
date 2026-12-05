"""Isolated Film Suite perf harness: the plugin router mounted like Hermes does it.

Runs in its OWN process (never the Hermes PID). Mirrors
hermes_cli/web_server_dashboard.py::_mount_one_plugin_api:
  spec_from_file_location("hermes_dashboard_plugin_film-suite", plugin_api.py),
  sys.modules registration before exec_module, app.include_router(router,
  prefix="/api/plugins/film-suite", dependencies=[Depends(<async yield scope>)]).
and serves it with uvicorn on a SelectorEventLoop (as `hermes serve` on Windows).

Safety: every socket connect to port 8188 (the live ComfyUI) is remapped to the
fake ComfyUI port given on the command line; nothing can reach the real one.

Instrumentation (all in-process, read via GET /__harness/stats):
  * /ping canary (plain async, returns immediately)
  * loop-lag monitor (10 ms sleeper; drift = time the loop could not run)
  * slow-callback tracer: every asyncio Handle that runs > SLOW_MS is recorded
    with the deepest Film Suite frame of the task it resumed (file:line:function)
  * per-route ASGI timing (server-side wall time + response bytes)
"""
from __future__ import annotations

import argparse
import asyncio
import asyncio.events as _events
import importlib.util
import json
import os
import socket
import sys
import threading
import time
from collections import defaultdict
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, required=True)
ap.add_argument("--comfy-port", type=int, required=True)
ap.add_argument("--home", required=True)
ap.add_argument("--localappdata", required=True)
ap.add_argument("--plugin-api", required=True)
ap.add_argument("--agent-root", required=True)
ap.add_argument("--pid-file", required=True)
ap.add_argument("--slow-ms", type=float, default=10.0)
ap.add_argument("--no-trace", action="store_true")
ARGS = ap.parse_args()

# Profile isolation BEFORE anything Hermes/Film Suite is imported.
os.environ["HERMES_HOME"] = ARGS.home
os.environ["LOCALAPPDATA"] = ARGS.localappdata
Path(ARGS.home).mkdir(parents=True, exist_ok=True)
Path(ARGS.localappdata).mkdir(parents=True, exist_ok=True)
Path(ARGS.pid_file).write_text(str(os.getpid()), encoding="ascii")

# --- hard guard: never reach the live ComfyUI on 8188 -------------------------
REMAPS = defaultdict(int)
_orig_connect = socket.socket.connect
_orig_connect_ex = socket.socket.connect_ex


def _remap(address):
    if isinstance(address, tuple) and len(address) >= 2 and address[1] == 8188:
        host = address[0]
        if host in ("127.0.0.1", "localhost"):
            REMAPS[host] += 1
            return ("127.0.0.1", ARGS.comfy_port)
        raise ConnectionRefusedError(f"perf harness refuses {host}:8188")
    return address


def _connect(self, address):
    return _orig_connect(self, _remap(address))


def _connect_ex(self, address):
    return _orig_connect_ex(self, _remap(address))


socket.socket.connect = _connect
socket.socket.connect_ex = _connect_ex

# --- slow callback tracer -----------------------------------------------------
SLOW_S = ARGS.slow_ms / 1000.0
import contextvars  # noqa: E402
CURRENT_ROUTE: contextvars.ContextVar[str] = contextvars.ContextVar("perf_route", default="")
SLOW: list[tuple[float, float, str, str]] = []  # (t, dur, film_frame, leaf_frame)
BUSY = {"total": 0.0, "n": 0}
T0 = time.perf_counter()
_orig_handle_run = _events.Handle._run


def _chain(cb):
    task = getattr(cb, "__self__", None)
    if not isinstance(task, asyncio.Task):
        return None, None
    coro = task.get_coro()
    film = leaf = None
    depth = 0
    while coro is not None and depth < 60:
        frame = getattr(coro, "cr_frame", None) or getattr(coro, "gi_frame", None)
        if frame is not None:
            code = frame.f_code
            desc = f"{code.co_filename}:{frame.f_lineno}:{code.co_qualname}"
            leaf = desc
            if "film-suite" in code.co_filename:
                film = desc
        coro = getattr(coro, "cr_await", None) or getattr(coro, "gi_yieldfrom", None)
        depth += 1
    if leaf is None:
        leaf = repr(task.get_coro())[:160]
    return film, leaf


def _traced_run(self):
    cb = self._callback
    film, leaf = _chain(cb)
    ctx = getattr(self, "_context", None)
    t = time.perf_counter()
    try:
        return _orig_handle_run(self)
    finally:
        dur = time.perf_counter() - t
        BUSY["total"] += dur
        BUSY["n"] += 1
        if dur >= SLOW_S:
            route = ctx.get(CURRENT_ROUTE, "") if ctx is not None else ""
            if leaf is None:
                leaf = repr(cb)[:200]
            # end-of-segment: where the task suspended next (or finished)
            film_end, leaf_end = _chain(cb)
            SLOW.append((t - T0, dur, film or "", leaf, film_end or "", leaf_end or "", route))


if not ARGS.no_trace:
    _events.Handle._run = _traced_run

# --- load the plugin exactly like Hermes -------------------------------------
sys.path.append(ARGS.agent_root)
from fastapi import Depends, FastAPI, Request  # noqa: E402
from starlette.responses import JSONResponse  # noqa: E402
import uvicorn  # noqa: E402

t_import = time.perf_counter()
module_name = "hermes_dashboard_plugin_film-suite"
spec = importlib.util.spec_from_file_location(module_name, ARGS.plugin_api)
mod = importlib.util.module_from_spec(spec)
sys.modules[module_name] = mod
spec.loader.exec_module(mod)
IMPORT_S = time.perf_counter() - t_import
# Belt and braces: the preview reader dials the fake directly as well.
_HUB = mod._IMAGE_PREVIEW_HUB
_HUB.url = f"ws://127.0.0.1:{ARGS.comfy_port}/ws?clientId=filmsuite-image-preview"
# Harness-side observation of when a KJ frame reached the in-process hub
# (instance attribute wrap; product code untouched).
HUB_FRAMES: list[tuple[float, str, int, float, int]] = []  # (epoch, prompt, step, handle_s, msg_len)
_orig_hub_handle = _HUB.handle


def _hub_handle(message):
    t = time.perf_counter()
    _orig_hub_handle(message)
    dur = time.perf_counter() - t
    if isinstance(message, str) and message.startswith('{"type": "kj_preview_override"'):
        entry = _HUB._entries.get(_HUB._current) if _HUB._current else None
        kj = getattr(entry, "kj", None) if entry is not None else None
        if kj:
            HUB_FRAMES.append((time.time(), _HUB._current, kj["step"], dur, len(message)))


_HUB.handle = _hub_handle


async def _plugin_route_scope(profile: str | None = None):
    # Stand-in for hermes_cli.web_server_dashboard._plugin_route_secret_scope
    # (an async yield dependency around _config_profile_scope).
    yield


# --- per-route timing (pure ASGI, no BaseHTTPMiddleware) ---------------------
ROUTES: dict[str, list[tuple[float, float, int, int]]] = defaultdict(list)  # (t, dur, bytes, status)


class Timing:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        t = time.perf_counter()
        meta = {"bytes": 0, "status": 0}
        CURRENT_ROUTE.set(scope.get("path", "").replace("/api/plugins/film-suite", ""))

        async def _send(message):
            if message["type"] == "http.response.start":
                meta["status"] = message["status"]
            elif message["type"] == "http.response.body":
                meta["bytes"] += len(message.get("body", b""))
            await send(message)

        try:
            await self.app(scope, receive, _send)
        finally:
            path = scope.get("path", "")
            if not path.startswith("/__harness"):
                ROUTES[path].append((t - T0, time.perf_counter() - t, meta["bytes"], meta["status"]))


app = FastAPI()
LAG = {"max": 0.0, "events": [], "samples": 0, "sum": 0.0}


@app.get("/ping")
async def ping():
    return {"ok": True}


@app.get("/__harness/stats")
async def stats():
    return JSONResponse({
        "pid": os.getpid(),
        "import_s": IMPORT_S,
        "uptime_s": time.perf_counter() - T0,
        "remaps": dict(REMAPS),
        "busy": dict(BUSY),
        "lag": {"max": LAG["max"], "samples": LAG["samples"], "sum": LAG["sum"], "events": LAG["events"]},
        "slow": SLOW,
        "routes": ROUTES,
        "hub_frames": HUB_FRAMES,
        "threads": [t.name for t in threading.enumerate()],
    })


@app.post("/__harness/reset")
async def reset():
    global T0
    SLOW.clear()
    ROUTES.clear()
    HUB_FRAMES.clear()
    BUSY.update(total=0.0, n=0)
    LAG.update(max=0.0, events=[], samples=0, sum=0.0)
    T0 = time.perf_counter()
    return {"ok": True}


@app.get("/__harness/default_spec")
async def default_spec(request: Request):
    q = request.query_params
    spec_module = importlib.import_module(mod._image_contract_module().__package__ + ".krea2_render_spec")
    return spec_module.default_spec_v2(int(q.get("seed", "1")), int(q.get("w", "1024")), int(q.get("h", "1024")))


SERVER: uvicorn.Server | None = None


@app.post("/__harness/shutdown")
async def shutdown():
    if SERVER is not None:
        SERVER.should_exit = True
    return {"ok": True}


app.include_router(mod.router, prefix="/api/plugins/film-suite", dependencies=[Depends(_plugin_route_scope)])
asgi = Timing(app)


async def lag_monitor():
    interval = 0.01
    while True:
        t = time.perf_counter()
        await asyncio.sleep(interval)
        lag = time.perf_counter() - t - interval
        LAG["samples"] += 1
        if lag > 0:
            LAG["sum"] += lag
        if lag > LAG["max"]:
            LAG["max"] = lag
        if lag >= 0.02:
            LAG["events"].append((t - T0, lag))


async def main():
    global SERVER
    config = uvicorn.Config(asgi, host="127.0.0.1", port=ARGS.port, log_level="warning", lifespan="off")
    SERVER = uvicorn.Server(config)
    monitor = asyncio.get_running_loop().create_task(lag_monitor())
    try:
        await SERVER.serve()
    finally:
        monitor.cancel()


if __name__ == "__main__":
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(main())
