"""Fake ComfyUI for the Film Suite perf harness (own process, never port 8188).

Speaks the subset the Krea create path uses:
  GET  /object_info/{cls}   (ModelPreviewOverrideKJ present -> KJ live preview on)
  GET  /system_stats /features /models/{folder}
  POST /prompt              (queues; one worker runs prompts sequentially like ComfyUI)
  GET  /queue  /history  /history/{id}
  GET  /view?filename=..&type=temp   (PNG at the graph's latent size)
  POST /api/jobs/{id}/cancel, POST /queue, POST /interrupt
  WS   /ws?clientId=..      (progress + kj_preview_override JPEG frames to the prompt's client_id)
Instrumentation:
  GET  /__fake/emits        per prompt: job id, step -> wall-clock emit time, frame bytes
  POST /__fake/config       {"steps":int|null,"step_ms":float,"preview_px":int,"flat_png":bool}
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import io
import json
import random
import time
import uuid
import zlib
import struct

from aiohttp import web, WSMsgType
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, required=True)
ap.add_argument("--pid-file", required=True)
ARGS = ap.parse_args()
if ARGS.port == 8188:
    raise SystemExit("fake ComfyUI must not use 8188")
open(ARGS.pid_file, "w").write(str(__import__("os").getpid()))

CONFIG = {"steps": 20, "step_ms": 750.0, "preview_px": 768, "flat_png": False, "decode_ms": 600.0}
CLIENTS: dict[str, set[web.WebSocketResponse]] = {}
QUEUE: list[dict] = []          # pending
RUNNING: list[dict] = []
HISTORY: dict[str, dict] = {}
EMITS: dict[str, dict] = {}
NUMBER = [0]
WAKE = asyncio.Event()
_FRAMES: dict[int, list[str]] = {}
_PNGS: dict[tuple[int, int, bool], bytes] = {}


def preview_frames(px: int) -> list[str]:
    """Six distinct ~px JPEG q80 frames (noisy gradients, realistic size)."""
    if px not in _FRAMES:
        out = []
        rng = random.Random(px)
        for k in range(6):
            base = Image.linear_gradient("L").resize((px, px)).convert("RGB")
            noise = Image.effect_noise((px, px), 40 + 10 * k).convert("RGB")
            img = Image.blend(base, noise, 0.5)
            img = Image.merge("RGB", [c.point(lambda v, s=rng.randint(0, 80): (v + s) % 256) for c in img.split()])
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=80)
            out.append(base64.b64encode(buf.getvalue()).decode("ascii"))
        _FRAMES[px] = out
    return _FRAMES[px]


def _png_chunk(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)


def output_png(w: int, h: int, flat: bool) -> bytes:
    key = (w, h, flat)
    if key not in _PNGS:
        if flat:
            raw = bytearray()
            for y in range(h):
                raw.append(0)
                raw += bytes((y % 256, 40, 90)) * w
            ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
            _PNGS[key] = b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + _png_chunk(b"IEND", b"")
        else:
            base = Image.linear_gradient("L").resize((w, h)).convert("RGB")
            noise = Image.effect_noise((w, h), 30).convert("RGB")
            buf = io.BytesIO()
            Image.blend(base, noise, 0.35).save(buf, "PNG", compress_level=4)
            _PNGS[key] = buf.getvalue()
    return _PNGS[key]


async def send(client_id: str, payload: dict) -> None:
    text = json.dumps(payload)
    for ws in list(CLIENTS.get(client_id, ())):
        try:
            await ws.send_str(text)
        except Exception:  # noqa: BLE001
            CLIENTS.get(client_id, set()).discard(ws)


def queue_item(entry: dict) -> list:
    return [entry["number"], entry["prompt_id"], entry["graph"], entry["extra_data"], ["167"]]


async def worker() -> None:
    while True:
        while not QUEUE:
            WAKE.clear()
            await WAKE.wait()
        entry = QUEUE.pop(0)
        RUNNING.append(entry)
        pid, cid = entry["prompt_id"], entry["client_id"]
        graph = entry["graph"]
        total = CONFIG["steps"] or int(((graph.get("38") or {}).get("inputs") or {}).get("steps") or 8)
        px = CONFIG["preview_px"]
        frames = preview_frames(px)
        rec = EMITS.setdefault(pid, {"job": entry["job"], "steps": {}, "bytes": len(frames[0]), "total": total})
        await send(cid, {"type": "execution_start", "data": {"prompt_id": pid, "timestamp": int(time.time() * 1000)}})
        await send(cid, {"type": "executing", "data": {"node": "38", "display_node": "38", "prompt_id": pid}})
        kj = "500" in graph
        sigmas = [round(1.0 - i / total, 4) for i in range(total + 1)]
        if kj:
            await send(cid, {"type": "kj_preview_override", "data": {"node_id": "500", "image": frames[0], "mime": "image/jpeg",
                                                                      "w": px, "h": px, "step": 0, "total": total, "sigmas": sigmas}})
        t_prev = time.perf_counter()
        for step in range(1, total + 1):
            if entry.get("cancel"):
                break
            await asyncio.sleep(CONFIG["step_ms"] / 1000.0)
            now = time.perf_counter()
            step_ms = round((now - t_prev) * 1000.0, 1)
            t_prev = now
            await send(cid, {"type": "progress", "data": {"value": step, "max": total, "prompt_id": pid, "node": "38"}})
            if kj:
                rec["steps"][step] = time.time()
                await send(cid, {"type": "kj_preview_override", "data": {
                    "node_id": "500", "image": frames[step % len(frames)], "mime": "image/jpeg", "w": px, "h": px,
                    "step": step, "total": total, "sigma": sigmas[step], "sigmas": None, "delta": 0.05,
                    "step_ms": step_ms, "avg_step_ms": CONFIG["step_ms"], "fps": None, "audio": None, "audio_spec": None}})
        if not entry.get("cancel"):
            await asyncio.sleep(CONFIG["decode_ms"] / 1000.0)
        RUNNING.remove(entry)
        latent = ((graph.get("37") or {}).get("inputs") or {})
        w, h = int(latent.get("width") or 1024), int(latent.get("height") or 1024)
        fname = f"ComfyUI_temp_{pid[:8]}_00001_.png"
        entry["png"] = (w, h, CONFIG["flat_png"])
        PNG_BY_NAME[fname] = entry["png"]
        status = "interrupted" if entry.get("cancel") else "success"
        HISTORY[pid] = {
            "prompt": queue_item(entry),
            "outputs": {} if entry.get("cancel") else {"167": {"images": [{"filename": fname, "subfolder": "", "type": "temp"}]}},
            "status": {"status_str": status, "completed": status == "success", "messages": []},
            "meta": {},
        }
        rec["done"] = time.time()
        await send(cid, {"type": "executing", "data": {"node": None, "prompt_id": pid}})
        await send(cid, {"type": "execution_success" if status == "success" else "execution_interrupted",
                         "data": {"prompt_id": pid, "timestamp": int(time.time() * 1000)}})


PNG_BY_NAME: dict[str, tuple[int, int, bool]] = {}
routes = web.RouteTableDef()


@routes.get("/object_info/{cls}")
async def object_info(request):
    cls = request.match_info["cls"]
    if cls == "ModelPreviewOverrideKJ":
        return web.json_response({cls: {"input": {"required": {}}, "output": ["MODEL"], "name": cls}})
    return web.json_response({cls: {"input": {"required": {}}, "output": [], "name": cls}})


@routes.get("/system_stats")
async def system_stats(request):
    return web.json_response({"system": {"os": "nt", "comfyui_version": "fake"}, "devices": []})


@routes.get("/features")
async def features(request):
    return web.json_response({"supports_preview_metadata": True})


@routes.get("/models/{folder}")
async def models(request):
    return web.json_response([])


@routes.post("/prompt")
async def prompt(request):
    body = await request.json()
    pid = str(uuid.uuid4())
    NUMBER[0] += 1
    extra = body.get("extra_data") or {}
    entry = {"prompt_id": pid, "number": NUMBER[0], "graph": body["prompt"], "extra_data": extra,
             "client_id": body.get("client_id") or "", "job": ((extra.get("studio") or {}).get("image_producer_job_id"))}
    QUEUE.append(entry)
    WAKE.set()
    return web.json_response({"prompt_id": pid, "number": entry["number"], "node_errors": {}})


@routes.get("/queue")
async def queue(request):
    return web.json_response({"queue_running": [queue_item(e) for e in RUNNING], "queue_pending": [queue_item(e) for e in QUEUE]})


@routes.post("/queue")
async def queue_delete(request):
    body = await request.json()
    for pid in body.get("delete") or []:
        QUEUE[:] = [e for e in QUEUE if e["prompt_id"] != pid]
    return web.Response(status=200)


@routes.post("/interrupt")
async def interrupt(request):
    body = await request.json()
    for e in RUNNING:
        if e["prompt_id"] == body.get("prompt_id"):
            e["cancel"] = True
    return web.Response(status=200)


@routes.post("/api/jobs/{pid}/cancel")
async def cancel(request):
    pid = request.match_info["pid"]
    QUEUE[:] = [e for e in QUEUE if e["prompt_id"] != pid]
    for e in RUNNING:
        if e["prompt_id"] == pid:
            e["cancel"] = True
    return web.json_response({"cancelled": True})


@routes.get("/history")
async def history_all(request):
    n = int(request.query.get("max_items", "100"))
    return web.json_response(dict(list(HISTORY.items())[-n:]))


@routes.get("/history/{pid}")
async def history_one(request):
    pid = request.match_info["pid"]
    return web.json_response({pid: HISTORY[pid]} if pid in HISTORY else {})


@routes.get("/view")
async def view(request):
    spec = PNG_BY_NAME.get(request.query.get("filename", ""))
    if spec is None:
        return web.Response(status=404)
    data = output_png(*spec)
    return web.Response(body=data, content_type="image/png")


@routes.get("/ws")
async def ws_handler(request):
    ws = web.WebSocketResponse(max_msg_size=16 * 1024 * 1024, compress=False)
    await ws.prepare(request)
    cid = request.query.get("clientId", "")
    CLIENTS.setdefault(cid, set()).add(ws)
    await ws.send_str(json.dumps({"type": "status", "data": {"status": {"exec_info": {"queue_remaining": 0}}, "sid": cid}}))
    try:
        async for msg in ws:
            if msg.type == WSMsgType.ERROR:
                break
    finally:
        CLIENTS.get(cid, set()).discard(ws)
    return ws


@routes.get("/__fake/emits")
async def emits(request):
    return web.json_response({"emits": EMITS, "clients": {k: len(v) for k, v in CLIENTS.items()}, "config": CONFIG,
                              "queue": len(QUEUE), "running": len(RUNNING), "history": len(HISTORY)})


@routes.post("/__fake/config")
async def config(request):
    CONFIG.update(await request.json())
    if CONFIG.get("reset_emits"):
        EMITS.clear()
        CONFIG.pop("reset_emits")
    return web.json_response(CONFIG)


async def start_worker(app):
    preview_frames(CONFIG["preview_px"])
    app["worker"] = asyncio.get_running_loop().create_task(worker())


app = web.Application(client_max_size=64 * 1024 * 1024)
app.add_routes(routes)
app.on_startup.append(start_worker)

if __name__ == "__main__":
    web.run_app(app, host="127.0.0.1", port=ARGS.port, print=None, access_log=None)
