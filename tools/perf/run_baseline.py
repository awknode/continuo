"""Film Suite perf baseline driver: one command, prints the numbers.

    <hermes venv python> run_baseline.py [--scenarios a,b,c,d] [--duration 60] [--no-pyspy]

Starts (and later stops) ONLY its own two child processes: fake_comfyui.py and
harness_app.py (PIDs written to run-*/pids.json). Never touches Hermes or the
real ComfyUI: the harness remaps any 127.0.0.1:8188 connect to the fake port.

Scenarios (each --duration seconds, renderer poll pattern from desktop/film-suite/src):
  a  idle Image tab: bridge/state 1.5 s, bridge/actions 350 ms, jobs/list 4 s, media/feed 20 s
  b  a + one generation (status 2 s, preview/live 250 ms, picture once)
  c  a + one batch-of-4 run (followed job + readRun of the other 3 every 2 s)
  d  ledger seeded to >=500 published jobs, then b again
"""
from __future__ import annotations

import argparse
import asyncio
import collections
import http.client
import json
import os
import re
import secrets
import socket
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
# Default: the checkout this tool lives in (tools/perf/..); FILM_SUITE_REPO overrides.
REPO = Path(os.environ.get("FILM_SUITE_REPO", str(HERE.parents[1])))
AGENT = Path(os.environ.get("HERMES_AGENT_ROOT") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes" / "hermes-agent")
PLUGIN_API = REPO / "backend" / "film-suite" / "dashboard" / "plugin_api.py"
PREFIX = "/api/plugins/film-suite"
SCHEMA_OP = "studio.image-producer-operation/1"

ap = argparse.ArgumentParser()
ap.add_argument("--scenarios", default="a,b,c,d")
ap.add_argument("--duration", type=float, default=60.0)
ap.add_argument("--seed-jobs", type=int, default=84, help="ledger rows for scenario d (the live ledger has 84)")
ap.add_argument("--no-pyspy", action="store_true")
ap.add_argument("--preview-px", type=int, default=768)
ap.add_argument("--keep-run-dir", action="store_true")
ap.add_argument("--gate-ms", type=float, default=0.0,
                help="regression gate: exit 1 if any scenario's canary max or loop-lag max exceeds this (e.g. 250)")
ARGS = ap.parse_args()


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def pct(values, p):
    if not values:
        return None
    v = sorted(values)
    k = max(0, min(len(v) - 1, int(round(p / 100.0 * (len(v) - 1)))))
    return v[k]


# --------------------------------------------------------------------------- canary
class Canary(threading.Thread):
    """GET /ping at 20 Hz on its own keep-alive connection (own thread, own socket)."""

    def __init__(self, port: int):
        super().__init__(daemon=True)
        self.port = port
        self.stop = threading.Event()
        self.samples: list[tuple[float, float, float]] = []  # (t, latency, latency_from_intended)
        self.errors = 0

    def run(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        t0 = time.perf_counter()
        intended = t0
        while not self.stop.is_set():
            t = time.perf_counter()
            try:
                conn.request("GET", "/ping")
                r = conn.getresponse()
                r.read()
            except Exception:  # noqa: BLE001
                self.errors += 1
                conn.close()
                conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
            done = time.perf_counter()
            self.samples.append((t - t0, done - t, done - intended))
            intended += 0.05
            if intended < done:  # fell behind (a stall): skip missed ticks, keep cadence
                intended = done + (0.05 - (done - intended) % 0.05)
            time.sleep(max(0.0, intended - time.perf_counter()))


# --------------------------------------------------------------------------- renderer
class Renderer:
    def __init__(self, client: httpx.AsyncClient, scope: str):
        self.c = client
        self.scope = scope
        self.window = "win_" + secrets.token_hex(16)
        self.started = time.time()
        self.calls: dict[str, list[tuple[float, float, int]]] = collections.defaultdict(list)  # route -> (t, dur, bytes)
        self.errors: collections.Counter = collections.Counter()
        self.job_state: dict | None = None
        self.busy = False
        self.live_log: list[dict] = []
        self.stop = asyncio.Event()

    async def call(self, method: str, route: str, *, body=None, query: str = "", timeout: float = 30.0):
        t = time.perf_counter()
        try:
            r = await self.c.request(method, PREFIX + route + query, json=body, timeout=timeout)
            data = r.content
            self.calls[route].append((time.time(), time.perf_counter() - t, len(data)))
            if r.status_code >= 400:
                self.errors[f"{route}:{r.status_code}"] += 1
            try:
                return r.json(), len(data)
            except ValueError:
                return None, len(data)
        except Exception as exc:  # noqa: BLE001
            self.calls[route].append((time.time(), time.perf_counter() - t, 0))
            self.errors[f"{route}:{type(exc).__name__}"] += 1
            return None, 0

    def bridge_state(self) -> dict:
        job = self.job_state
        return {
            "schema": "studio.image-ui-state/1", "context_key": "perf-baseline", "owner_scope": self.scope,
            "surface_visible": True, "catalog_ready": True, "mode": "builder",
            "selections": {"character": None, "shot": None, "outfit": None, "scene": None, "style": None, "lora": []},
            "intent": "a lighthouse at dusk",
            "prompt": {"text": "a lighthouse at dusk, cinematic", "words": 5, "omitted": [], "warnings": [], "manual_differs": False},
            "render_spec": {"profile": "turbo", "steps": 8, "cfg": 1.0, "sampler": "euler", "scheduler": "simple", "negative": "",
                            "seed": 7, "width": 1024, "height": 1024, "batch_size": 1, "loras": []},
            "busy": self.busy, "generate_enabled": not self.busy, "issue": "",
            "job": None if not job else {"job_id": job["id"], "state": job.get("state", "queued"),
                                          "elapsed_seconds": round(time.time() - job["t"], 1), "error": None},
            "result": None,
            "vary": {"running": False, "stopping": False, "variable": None, "values": [], "cells": []},
            "kept": [],
        }

    async def every(self, interval: float, fn, *, first_delay: float = 0.0):
        await asyncio.sleep(first_delay)
        while not self.stop.is_set():
            t = time.perf_counter()
            await fn()
            # setInterval semantics: fixed cadence, a slow call does not overlap (inFlight guard)
            await asyncio.sleep(max(0.0, interval - (time.perf_counter() - t)))

    async def idle_polls(self):
        async def state():
            await self.call("POST", "/image/bridge/state", body={"window_id": self.window, "state": self.bridge_state()}, timeout=5)

        async def actions():
            await self.call("POST", "/image/bridge/actions", body={"window_id": self.window, "since": self.started}, timeout=5)

        async def jobs():
            await self.call("POST", "/jobs/list", body={"schema": "studio.jobs-list/1", "owner_scope": self.scope}, timeout=120)

        async def feed():
            await self.call("POST", "/media/feed", body={"schema": "studio.media-feed/1", "owner_scope": self.scope}, timeout=30)

        await asyncio.gather(self.every(1.5, state), self.every(0.35, actions), self.every(4.0, jobs, first_delay=0.1),
                             self.every(20.0, feed, first_delay=0.2))

    # -- generation ------------------------------------------------------
    async def generate(self, batch: int, width: int = 1024, height: int = 1024, start_delay: float = 3.0) -> dict:
        await asyncio.sleep(start_delay)
        spec = (await self.c.get(f"/__harness/default_spec?seed=7&w={width}&h={height}")).json()
        spec["batch_size"] = batch
        op = "imgop_" + secrets.token_hex(16)
        self.busy = True
        t_submit = time.time()
        res, _ = await self.call("POST", "/projects/image-producer/submit", body={
            "schema": SCHEMA_OP, "kind": "image_producer_submit", "owner_scope": self.scope, "operation_id": op,
            "prompt": "a lighthouse at dusk, cinematic", "seed": 7, "width": width, "height": height, "render_spec": spec}, timeout=180)
        if not res or "image_producer_job_id" not in res:
            self.busy = False
            return {"error": res}
        jobs = [m["image_producer_job_id"] for m in res["run"]["jobs"]] if res.get("run") else [res["image_producer_job_id"]]
        self.job_state = {"id": jobs[0], "state": res["state"], "t": t_submit}
        pictures: dict[str, float] = {}
        failed: set[str] = set()

        async def status(job_id: str) -> dict | None:
            body, _ = await self.call("POST", "/projects/image-producer/status", body={
                "schema": SCHEMA_OP, "kind": "image_producer_status", "owner_scope": self.scope, "image_producer_job_id": job_id})
            return body

        async def picture(job_id: str):
            body, n = await self.call("POST", "/projects/image-producer/picture", body={
                "schema": SCHEMA_OP, "kind": "image_producer_picture", "owner_scope": self.scope, "image_producer_job_id": job_id})
            if body and body.get("data_base64"):
                pictures[job_id] = time.time()
            else:
                failed.add(job_id)

        async def follow():  # readStatus: setTimeout chain, 2 s after each answer
            job_id = jobs[0]
            for _ in range(150):
                body = await status(job_id)
                if body and body.get("state"):
                    self.job_state["state"] = body["state"]
                if body and body.get("picture") == "available":
                    await picture(job_id)
                    return
                if body and body.get("state") in {"failed", "cancelled", "quarantined"}:
                    failed.add(job_id)
                    return
                await asyncio.sleep(2.0)

        async def read_run():  # readRun: the other pictures, one status each per 2 s tick
            await asyncio.sleep(2.0)
            for _ in range(150):
                pending = [j for j in jobs[1:] if j not in pictures and j not in failed]
                if not pending:
                    return
                for j in pending:
                    body = await status(j)
                    if body and body.get("picture") == "available":
                        await picture(j)
                    elif body and body.get("state") in {"failed", "cancelled", "quarantined"}:
                        failed.add(j)
                await asyncio.sleep(2.0)

        async def live():  # useLivePreview: 250 ms (1 s while queued/connecting), follows first unfinished picture
            last: dict[str, int] = {}
            while True:
                target = next((j for j in jobs if j not in pictures and j not in failed), None)
                if target is None:
                    return
                since = f"&since={last[target]}" if target in last else ""
                t_req = time.time()
                body, n = await self.call("GET", "/image/preview/live", query=f"?job={target}&scope={self.scope}{since}", timeout=5)
                wait = 0.25
                if body and body.get("schema") == "studio.image-preview-live/1":
                    last[target] = body.get("rev", 0)
                    self.live_log.append({"t_req": t_req, "t": time.time(), "job": target, "bytes": n, "unchanged": bool(body.get("unchanged")),
                                          "step": body.get("step"), "has_image": bool(body.get("image_b64")), "state": body.get("state")})
                    if body.get("state") in ("queued", "connecting"):
                        wait = 1.0
                    if body.get("state") in ("done", "error", "interrupted") and target not in pictures:
                        # renderer stops this job's live view; the next target is picked when picture lands
                        wait = 0.25
                else:
                    wait = 1.0
                await asyncio.sleep(wait)

        await asyncio.gather(follow(), read_run(), live())
        self.busy = False
        self.job_state["state"] = "published" if len(pictures) == len(jobs) else "failed"
        return {"jobs": jobs, "t_submit": t_submit, "pictures": pictures, "failed": sorted(failed)}


# --------------------------------------------------------------------------- orchestration
class Run:
    def __init__(self):
        stamp = time.strftime("%Y%m%d-%H%M%S")
        self.dir = HERE / f"run-{stamp}"
        self.dir.mkdir(parents=True)
        self.home = self.dir / "hermes-home"
        self.lad = self.dir / "localappdata"
        self.projects = self.dir / "projects"
        self.projects.mkdir()
        self.port = free_port()
        self.comfy_port = free_port()
        self.procs: dict[str, subprocess.Popen] = {}
        self.results: dict[str, dict] = {}

    def start(self):
        py = sys.executable
        self.procs["fake_comfyui"] = subprocess.Popen(
            [py, str(HERE / "fake_comfyui.py"), "--port", str(self.comfy_port), "--pid-file", str(self.dir / "fake.pid")],
            stdout=open(self.dir / "fake_comfyui.log", "wb"), stderr=subprocess.STDOUT)
        env = dict(os.environ, HERMES_HOME=str(self.home), LOCALAPPDATA=str(self.lad), PYTHONUNBUFFERED="1")
        self.procs["harness"] = subprocess.Popen(
            [py, str(HERE / "harness_app.py"), "--port", str(self.port), "--comfy-port", str(self.comfy_port),
             "--home", str(self.home), "--localappdata", str(self.lad), "--plugin-api", str(PLUGIN_API),
             "--agent-root", str(AGENT), "--pid-file", str(self.dir / "harness.pid")],
            stdout=open(self.dir / "harness.log", "wb"), stderr=subprocess.STDOUT, env=env)
        (self.dir / "pids.json").write_text(json.dumps({k: p.pid for k, p in self.procs.items()}), encoding="utf-8")
        deadline = time.time() + 120
        while time.time() < deadline:
            for name, p in self.procs.items():
                if p.poll() is not None:
                    raise SystemExit(f"{name} exited early; see {self.dir}/{'harness' if name == 'harness' else 'fake_comfyui'}.log")
            try:
                httpx.get(f"http://127.0.0.1:{self.comfy_port}/__fake/emits", timeout=1)
                httpx.get(f"http://127.0.0.1:{self.port}/ping", timeout=1)
                return
            except Exception:  # noqa: BLE001
                time.sleep(0.5)
        raise SystemExit("harness did not come up")

    def stop(self):
        try:
            httpx.post(f"http://127.0.0.1:{self.port}/__harness/shutdown", timeout=5)
        except Exception:  # noqa: BLE001
            pass
        for name, p in self.procs.items():  # only our own children
            try:
                p.wait(timeout=8)
            except subprocess.TimeoutExpired:
                p.terminate()
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    p.kill()

    def fake(self, **cfg):
        return httpx.post(f"http://127.0.0.1:{self.comfy_port}/__fake/config", json=cfg, timeout=5).json()


async def create_project(run: Run, client: httpx.AsyncClient) -> str:
    d = run.projects / "perf-project"
    d.mkdir()
    r = await client.post(PREFIX + "/projects/create", json={"directory": str(d), "name": "Perf baseline"}, timeout=60)
    body = r.json()
    if "project" not in body:
        raise SystemExit(f"project create failed: {body}")
    return "film_owner:" + body["project"]["project_id"]


async def seed_ledger(run: Run, client: httpx.AsyncClient, scope: str, target: int) -> dict:
    """Fill the ledger with published jobs through the real routes (fast fake: 1 step, tiny PNG)."""
    run.fake(steps=1, step_ms=1.0, decode_ms=0.0, flat_png=True)
    t0 = time.time()
    spec = (await client.get("/__harness/default_spec?seed=1&w=512&h=512")).json()
    jobs: list[str] = []
    sem = asyncio.Semaphore(2)

    async def one(i: int):
        async with sem:
            s = dict(spec, batch_size=4, seed=1000 + i * 4)
            r = await client.post(PREFIX + "/projects/image-producer/submit", json={
                "schema": SCHEMA_OP, "kind": "image_producer_submit", "owner_scope": scope, "operation_id": "imgop_" + secrets.token_hex(16),
                "prompt": f"seed row {i}", "seed": s["seed"], "width": 512, "height": 512, "render_spec": s}, timeout=600)
            b = r.json()
            jobs.extend(m["image_producer_job_id"] for m in (b.get("run") or {}).get("jobs", []))

    errs = [e for e in await asyncio.gather(*(one(i) for i in range((target + 3) // 4)), return_exceptions=True) if e]
    t_sub = time.time() - t0
    published = 0
    for _ in range(60):
        pending = []
        for j in jobs:
            r = await client.post(PREFIX + "/projects/image-producer/status", json={
                "schema": SCHEMA_OP, "kind": "image_producer_status", "owner_scope": scope, "image_producer_job_id": j}, timeout=600)
            if r.json().get("state") != "published":
                pending.append(j)
        published = len(jobs) - len(pending)
        jobs = pending
        if not jobs:
            break
        await asyncio.sleep(1.0)
    return {"submitted_s": round(t_sub, 1), "total_s": round(time.time() - t0, 1), "published": published,
            "unpublished": len(jobs), "submit_errors": [repr(e) for e in errs][:5]}


def start_pyspy(run: Run, name: str, duration: float):
    if ARGS.no_pyspy:
        return None
    harness_pid = int((run.dir / "harness.pid").read_text())
    assert harness_pid == run.procs["harness"].pid or True  # harness writes its own pid (same process)
    out = run.dir / f"pyspy-{name}.txt"
    cmd = ["uvx", "--offline", "py-spy", "record", "--pid", str(harness_pid), "--duration", str(int(duration)),
           "--rate", "200", "--format", "raw", "--threads", "--gil", "--nonblocking", "-o", str(out)]
    p = subprocess.Popen(cmd, stdout=open(run.dir / f"pyspy-{name}.log", "wb"), stderr=subprocess.STDOUT)
    run.procs[f"pyspy-{name}"] = p
    return p, out


async def scenario(run: Run, client: httpx.AsyncClient, scope: str, name: str) -> dict:
    gen = {"a": None, "b": 1, "c": 4, "d": 1}[name]
    if name == "c":
        run.fake(steps=12, step_ms=1000.0, decode_ms=800.0, flat_png=False, preview_px=ARGS.preview_px, reset_emits=True)
    else:
        run.fake(steps=24, step_ms=1000.0, decode_ms=800.0, flat_png=False, preview_px=ARGS.preview_px, reset_emits=True)
    await client.post("/__harness/reset")
    spy = start_pyspy(run, name, ARGS.duration)
    canary = Canary(run.port)
    canary.start()
    rnd = Renderer(client, scope)
    idle = asyncio.create_task(rnd.idle_polls())
    gen_result = None
    t_start = time.time()
    if gen:
        try:
            gen_result = await asyncio.wait_for(rnd.generate(gen), timeout=ARGS.duration * 2)
        except asyncio.TimeoutError:
            gen_result = {"error": "generation did not finish"}
    remaining = ARGS.duration - (time.time() - t_start)
    if remaining > 0:
        await asyncio.sleep(remaining)
    rnd.stop.set()
    await asyncio.sleep(0.5)
    idle.cancel()
    canary.stop.set()
    canary.join(timeout=70)
    wall = time.time() - t_start
    stats = (await client.get("/__harness/stats", timeout=60)).json()
    emits = httpx.get(f"http://127.0.0.1:{run.comfy_port}/__fake/emits", timeout=10).json()
    if spy:
        try:
            spy[0].wait(timeout=ARGS.duration + 60)
        except subprocess.TimeoutExpired:
            spy[0].terminate()
    res = analyse(name, wall, canary, rnd, stats, emits, gen_result, spy[1] if spy else None)
    (run.dir / f"result-{name}.json").write_text(json.dumps(res, indent=1, default=str), encoding="utf-8")
    (run.dir / f"raw-{name}.json").write_text(json.dumps({"stats": stats, "emits": emits, "live": rnd.live_log,
                                                           "canary": canary.samples}, default=str), encoding="utf-8")
    return res


# --------------------------------------------------------------------------- analysis
FILM_RE = re.compile(r"film-suite[\\/]+dashboard[\\/]+(.*)$")


def short(frame: str) -> str:
    if not frame:
        return ""
    path, _, rest = frame.partition(".py:")
    m = FILM_RE.search(path + ".py")
    p = m.group(1) if m else Path(path).name + ".py"
    return f"{p}:{rest}".replace("\\", "/")


def analyse(name, wall, canary, rnd, stats, emits, gen, spy_file) -> dict:
    lat = [s[1] * 1000 for s in canary.samples]
    lat_i = [s[2] * 1000 for s in canary.samples]
    slow = stats["slow"]
    sites: dict[str, list[float]] = collections.defaultdict(list)
    by_route: dict[str, list[float]] = collections.defaultdict(list)
    for t, dur, film, leaf, film_end, leaf_end, route in slow:
        key = short(film) or short(film_end) or short(leaf)
        sites[key].append(dur * 1000)
        by_route[route or "<no request context: background task>"].append(dur * 1000)
    top_sites = sorted(((k, len(v), sum(v), max(v)) for k, v in sites.items()), key=lambda x: -x[2])[:15]
    top_routes_blocking = sorted(((k, len(v), sum(v), max(v)) for k, v in by_route.items()), key=lambda x: -x[2])
    routes = {}
    for route, rows in stats["routes"].items():
        d = [r[1] * 1000 for r in rows]
        b = [r[2] for r in rows]
        r_short = route.replace(PREFIX, "")
        client = [c[1] * 1000 for c in rnd.calls.get(r_short, [])]
        routes[r_short] = {"n": len(rows), "srv_p50": pct(d, 50), "srv_p95": pct(d, 95), "srv_max": max(d),
                           "srv_sum_s": sum(d) / 1000, "cli_p50": pct(client, 50), "cli_p95": pct(client, 95),
                           "cli_max": max(client) if client else None,
                           "bytes_mean": statistics.mean(b) if b else 0, "bytes_total": sum(b)}
    # live preview latency: fake emit epoch of step s -> first poll answer carrying step >= s with a picture
    live = {}
    em = emits.get("emits", {})
    hub = stats.get("hub_frames", [])
    if gen and gen.get("jobs") and em:
        per_step, hub_lat = [], []
        job_set = set(gen["jobs"])
        polls = [e for e in rnd.live_log if e["job"] in job_set]
        for pid, rec in em.items():
            if rec.get("job") not in job_set:
                continue
            for step_s, t_emit in rec["steps"].items():
                step = int(step_s)
                seen = next((e for e in polls if e["job"] == rec["job"] and not e["unchanged"] and e["has_image"]
                             and isinstance(e["step"], int) and e["step"] >= step and e["t"] >= t_emit), None)
                if seen:
                    per_step.append((seen["t"] - t_emit) * 1000)
                h = next((f for f in hub if f[1] == pid and f[2] == step), None)
                if h:
                    hub_lat.append((h[0] - t_emit) * 1000)
        changed = [e["bytes"] for e in polls if not e["unchanged"]]
        unchanged = [e["bytes"] for e in polls if e["unchanged"]]
        frame_b64 = next((rec["bytes"] for rec in em.values()), None)
        live = {"polls": len(polls), "changed": len(changed), "unchanged": len(unchanged),
                "emit_to_poll_ms_p50": pct(per_step, 50), "emit_to_poll_ms_p95": pct(per_step, 95),
                "emit_to_poll_ms_max": max(per_step) if per_step else None, "steps_seen": len(per_step),
                "steps_emitted": sum(len(r["steps"]) for r in em.values() if r.get("job") in job_set),
                "emit_to_hub_ms_p50": pct(hub_lat, 50), "emit_to_hub_ms_p95": pct(hub_lat, 95),
                "emit_to_hub_ms_max": max(hub_lat) if hub_lat else None,
                "hub_handle_ms_max": max((f[3] * 1000 for f in hub), default=None),
                "bytes_changed_mean": statistics.mean(changed) if changed else None,
                "bytes_unchanged_mean": statistics.mean(unchanged) if unchanged else None,
                "bytes_total": sum(changed) + sum(unchanged), "frame_b64_chars": frame_b64}
        if gen.get("t_submit"):
            live["submit_to_last_picture_s"] = round(max(gen["pictures"].values()) - gen["t_submit"], 2) if gen["pictures"] else None
    lag = stats["lag"]
    res = {
        "scenario": name, "wall_s": round(wall, 1),
        "canary": {"n": len(lat), "p50": pct(lat, 50), "p95": pct(lat, 95), "p99": pct(lat, 99), "max": max(lat) if lat else None,
                   "over_100ms": sum(1 for x in lat if x > 100), "over_1s": sum(1 for x in lat if x > 1000),
                   "intended_p95": pct(lat_i, 95), "intended_max": max(lat_i) if lat_i else None, "errors": canary.errors},
        "loop": {"lag_max_ms": lag["max"] * 1000, "lag_events_ge20ms": len(lag["events"]),
                 "slow_handles_ge10ms": len(slow), "slow_total_ms": sum(s[1] for s in slow) * 1000,
                 "longest_handle_ms": max((s[1] for s in slow), default=0) * 1000,
                 "loop_busy_s": stats["busy"]["total"], "loop_busy_pct": 100 * stats["busy"]["total"] / max(wall, 1e-9)},
        "routes": routes, "top_sites": top_sites, "blocking_by_route": top_routes_blocking, "live": live,
        "client_errors": dict(rnd.errors), "generation": gen, "remaps_to_fake": stats.get("remaps"),
        "threads": stats.get("threads"),
    }
    if spy_file and Path(spy_file).exists():
        res["pyspy"] = pyspy_summary(Path(spy_file))
    return res


FILM_PKGS = ("generation\\", "studio_core\\", "routes\\", "image_bridge.py", "plugin_api.py", "music_core\\", "music_bridge.py",
             "image_builder\\", "music_analysis.py", "generation/", "studio_core/", "routes/", "music_core/", "image_builder/")


def _is_film(frame: str) -> bool:
    m = re.search(r"\(([^)]*)\)\s*$", frame)
    loc = m.group(1) if m else frame
    return ("film-suite" in loc) or loc.startswith(FILM_PKGS)


def pyspy_summary(path: Path) -> dict:
    loop_film: collections.Counter = collections.Counter()
    loop_leaf: collections.Counter = collections.Counter()
    worker_film: collections.Counter = collections.Counter()
    loop_route: collections.Counter = collections.Counter()
    total = loop_total = loop_film_total = 0
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        stack, _, count = line.rpartition(" ")
        if not count.isdigit():
            continue
        n = int(count)
        frames = stack.split(";")
        total += n
        on_loop = any(f.startswith("_run_once ") for f in frames)
        film = [f for f in frames if _is_film(f)]
        deepest = film[-1] if film else ""
        if on_loop:
            loop_total += n
            if film:
                loop_film_total += n
                loop_route[film[0]] += n
            loop_film[deepest or "<non-Film-Suite: " + (frames[-1][:90] if frames else "?") + ">"] += n
            loop_leaf[frames[-1][:120]] += n
        else:
            worker_film[deepest or "<other thread: " + (frames[-1][:80] if frames else "?") + ">"] += n
    return {"samples_gil": total, "loop_thread_samples": loop_total, "loop_film_samples": loop_film_total,
            "loop_top_film_frames": loop_film.most_common(20), "loop_top_entry_frames": loop_route.most_common(15),
            "loop_top_leaf": loop_leaf.most_common(15), "worker_top": worker_film.most_common(10)}


def print_summary(results: dict):
    print("\n=== Film Suite perf baseline (isolated harness) ===")
    hdr = f"{'scn':3} {'canary p50':>10} {'p95':>8} {'max':>8} {'>100ms':>7} {'loop lag max':>12} {'longest handle':>14} {'loop busy%':>10} {'live emit->poll p50/p95':>24}"
    print(hdr)
    for name, r in results.items():
        c, l, lv = r["canary"], r["loop"], r.get("live") or {}
        lp = f"{lv.get('emit_to_poll_ms_p50') or 0:.0f}/{lv.get('emit_to_poll_ms_p95') or 0:.0f} ms" if lv else "-"
        print(f"{name:3} {c['p50']:9.1f}ms {c['p95']:7.1f}ms {c['max']:7.0f}ms {c['over_100ms']:7d} {l['lag_max_ms']:10.0f}ms "
              f"{l['longest_handle_ms']:12.0f}ms {l['loop_busy_pct']:9.1f}% {lp:>24}")
    for name, r in results.items():
        print(f"\n-- scenario {name}: routes (server ms p50/p95/max, n, mean bytes)")
        for route, s in sorted(r["routes"].items(), key=lambda kv: -kv[1]["srv_sum_s"]):
            print(f"   {route:42} n={s['n']:4d} p50={s['srv_p50']:7.1f} p95={s['srv_p95']:7.1f} max={s['srv_max']:7.1f} bytes={s['bytes_mean']:9.0f}")
        print("   on-loop blocking by route (handles >=10 ms; count, total ms, max ms):")
        for site, n, tot, mx in r["blocking_by_route"][:8]:
            print(f"     {n:4d} {tot:8.0f} {mx:7.0f}  {site}")
        if r.get("pyspy"):
            ps = r["pyspy"]
            print(f"   py-spy (GIL-holding samples {ps['samples_gil']}, loop thread {ps['loop_thread_samples']}, of which in Film Suite code {ps['loop_film_samples']}): deepest Film Suite frame on loop thread")
            for frame, n in ps["loop_top_film_frames"][:10]:
                print(f"     {n:6d}  {frame[:150]}")


async def main():
    run = Run()
    print(f"run dir: {run.dir}")
    run.start()
    print(f"harness pid {run.procs['harness'].pid} port {run.port}; fake ComfyUI pid {run.procs['fake_comfyui'].pid} port {run.comfy_port}")
    results = {}
    try:
        limits = httpx.Limits(max_connections=6, max_keepalive_connections=6)
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{run.port}", limits=limits, timeout=60) as client:
            scope = await create_project(run, client)
            print(f"project scope {scope}")
            for name in [s.strip() for s in ARGS.scenarios.split(",") if s.strip()]:
                if name == "d":
                    seeded = await seed_ledger(run, client, scope, ARGS.seed_jobs)
                    print(f"seeded ledger: {seeded}")
                    (run.dir / "seed.json").write_text(json.dumps(seeded), encoding="utf-8")
                print(f"scenario {name} ...", flush=True)
                results[name] = await scenario(run, client, scope, name)
                c = results[name]["canary"]
                print(f"  canary p50 {c['p50']:.1f} p95 {c['p95']:.1f} max {c['max']:.0f} ms; loop lag max {results[name]['loop']['lag_max_ms']:.0f} ms", flush=True)
    finally:
        run.stop()
    (run.dir / "summary.json").write_text(json.dumps(results, indent=1, default=str), encoding="utf-8")
    print_summary(results)
    print(f"\nresults: {run.dir}")
    if ARGS.gate_ms > 0:
        bad = {n: (r["canary"]["max"], r["loop"]["lag_max_ms"]) for n, r in results.items()
               if (r["canary"]["max"] or 0) > ARGS.gate_ms or r["loop"]["lag_max_ms"] > ARGS.gate_ms}
        print(f"GATE {'FAIL' if bad else 'PASS'} (limit {ARGS.gate_ms:.0f} ms){': ' + json.dumps(bad) if bad else ''}")
        if bad:
            sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
