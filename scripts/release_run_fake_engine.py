"""A small fake ComfyUI for proving ``scripts/release_run.py`` without the artist's engine (BCK-240).

Developer tool, never shipped. It serves the routes the product and the release run use:
GET /system_stats, /object_info, /object_info/<Class>, /queue, /history[/<id>], /view, /models/<folder>, /features;
POST /prompt, /upload/image, /obvpm/h3/delete_take. A queued prompt "finishes" after ``--job-seconds`` with tiny valid media made by
ffmpeg (PNG / MP4 / FLAC) of the size and length the graph asks for; an H3 take
gets its ``.mctx.safetensors`` sidecar (header only) and a continuation take is trimmed by its held windows. Foreign pending prompts (another user's work)
can be seeded with ``--pending N`` and drain after ``--drain-seconds``; the run must wait behind them.

Every request is counted (GET /fake/stats). Calls the release run must never make (/interrupt, /free, POST /queue,
POST /history) are answered but counted under ``forbidden``.

  python scripts/release_run_fake_engine.py --port 48231 --object-info live.json [--megapixels-step 0.1]
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import re
import subprocess
import threading
import time
import uuid
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

FORBIDDEN = ("/interrupt", "/free")


class Engine:
    def __init__(self, object_info: dict, version: str, out: Path, ffmpeg: str, job_seconds: float,
                 pending: int, drain_seconds: float):
        self.object_info, self.version, self.out, self.ffmpeg = object_info, version, out, ffmpeg
        self.job_seconds, self.lock = job_seconds, threading.Lock()
        self.model_files: set[str] = _model_names(object_info)
        self.upload_answer_type: str | None = None  # --upload-answer-type: a fault switch (answers another folder)
        self.system_stats = {"system": {"os": "fake", "comfyui_version": version, "python_version": "3",
                                        "required_frontend_version": "1.59.1", "installed_templates_version": "0.11.107",
                                        "required_templates_version": "0.11.107", "ram_total": 64 << 30, "ram_free": 48 << 30,
                                        "embedded_python": False},
                             "devices": [{"name": "fake-gpu", "type": "cuda", "index": 0, "vram_total": 32 << 30,
                                          "vram_free": 30 << 30, "torch_vram_total": 32 << 30, "torch_vram_free": 30 << 30}]}
        self.counts: Counter = Counter()
        self.forbidden: Counter = Counter()
        self.prompts: list[dict] = []  # every accepted /prompt, in order
        self.staged_deletes = 0  # POST /obvpm/h3/delete_take: the product removing its own staged continuation copies
        self.history: dict[str, dict] = {}
        self.running: list[list] = []
        self.pending: list[list] = []
        self.number = 0
        self.seed_foreign(pending, drain_seconds)
        threading.Thread(target=self._worker, daemon=True).start()

    # -- queue -------------------------------------------------------------------------------------------------
    def seed_foreign(self, count: int, drain_seconds: float) -> None:
        with self.lock:
            for _ in range(count):
                self.number += 1
                self.pending.append([self.number, "foreign-" + uuid.uuid4().hex, {}, {"client_id": "someone-else"}, [],
                                     time.monotonic() + drain_seconds])

    def queue_view(self) -> dict:
        with self.lock:
            return {"queue_running": [item[:5] for item in self.running], "queue_pending": [item[:5] for item in self.pending]}

    def submit(self, body: dict) -> dict:
        graph = body.get("prompt")
        if not isinstance(graph, dict) or not graph:
            return {"error": {"type": "invalid_prompt", "message": "no graph"}, "node_errors": {}}
        missing = sorted({n.get("class_type") for n in graph.values() if n.get("class_type") not in self.object_info})
        if missing:
            return {"error": {"type": "invalid_prompt", "message": "missing node types " + ", ".join(missing)}, "node_errors": {}}
        pid = str(uuid.uuid4())
        extra = dict(body.get("extra_data") or {})
        extra.setdefault("client_id", body.get("client_id"))
        extra["create_time"] = int(time.time() * 1000)
        outputs = [k for k, n in graph.items() if _is_output(n.get("class_type", ""))]
        with self.lock:
            self.number += 1
            self.pending.append([self.number, pid, graph, extra, outputs, None])
            self.prompts.append({"prompt_id": pid, "pending_before": len(self.pending) - 1, "running_before": len(self.running),
                                 "classes": sorted({n.get("class_type") for n in graph.values()})})
        return {"prompt_id": pid, "number": self.number, "node_errors": {}}

    def _worker(self) -> None:
        while True:
            time.sleep(0.05)
            with self.lock:
                if self.running or not self.pending:
                    continue
                head = self.pending[0]
                if head[5] is not None and time.monotonic() < head[5]:
                    continue  # a foreign prompt still "rendering" in front
                self.running.append(self.pending.pop(0))
                item = self.running[0]
            if item[1].startswith("foreign-"):
                with self.lock:
                    self.running.clear()
                continue
            time.sleep(self.job_seconds)
            try:
                outputs, status = self._render(item[2]), {"status_str": "success", "completed": True, "messages": []}
            except Exception as exc:  # noqa: BLE001 - a fake render error is a ComfyUI execution error
                outputs = {}
                status = {"status_str": "error", "completed": False,
                          "messages": [["execution_error", {"exception_message": str(exc)[:300], "node_type": "fake"}]]}
            with self.lock:
                self.history[item[1]] = {"prompt": item[:5], "outputs": outputs, "status": status, "meta": {}}
                self.running.clear()

    # -- media -------------------------------------------------------------------------------------------------
    def _ff(self, args: list[str], target: Path) -> None:
        target.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *args, str(target)], check=True,
                       capture_output=True, timeout=120)

    def _render(self, graph: dict) -> dict:
        outputs: dict = {}
        width, height = _picture_size(graph, self.out)
        seconds = _seconds(graph)
        for node_id, node in graph.items():
            cls, inputs = node.get("class_type", ""), node.get("inputs", {})
            stem = f"fake_{uuid.uuid4().hex[:12]}"
            if cls in ("PreviewImage", "SaveImage"):
                kind = "temp" if cls == "PreviewImage" else "output"
                name = stem + ".png"
                self._ff(["-f", "lavfi", "-i", f"color=c=0x406080:s={width}x{height}:d=1", "-frames:v", "1"], self.out / kind / name)
                outputs[node_id] = {"images": [{"filename": name, "subfolder": "", "type": kind}]}
            elif cls == "PreviewAny":
                source = _linked(graph, inputs.get("source"))
                if source is not None and graph[source].get("class_type", "").startswith("H3TrimAndSaveVideo"):
                    folder = graph[source]["inputs"].get("base_folder", "studio-h3")
                    target = self.out / "output" / folder / (stem + ".mp4")
                    self._video(target, width, height, seconds)
                    if graph[source].get("class_type") == "H3TrimAndSaveVideoWithMCtx":
                        _write_sidecar(graph, target, width, height, self.out)
                    outputs[node_id] = {"text": [str(target)]}
                else:
                    outputs[node_id] = {"text": [_text_of(graph, source) or "fake engine text"]}
            elif re.match(r"^(Save|Preview)Audio", cls):
                kind = "temp" if cls.startswith("Preview") else "output"
                name = stem + ".flac"
                self._ff(["-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=44100:duration={seconds}", "-ac", "2"],
                         self.out / kind / name)
                outputs[node_id] = {"audio": [{"filename": name, "subfolder": "", "type": kind}]}
            elif cls in ("SaveVideo", "VHS_VideoCombine", "SaveWEBM"):
                name = stem + ".mp4"
                self._video(self.out / "output" / name, width, height, seconds)
                key = "gifs" if cls == "VHS_VideoCombine" else "images"
                outputs[node_id] = {key: [{"filename": name, "subfolder": "", "type": "output"}]}
        return outputs

    def _video(self, target: Path, width: int, height: int, seconds: float) -> None:
        self._ff(["-f", "lavfi", "-i", f"testsrc=s={width}x{height}:r=24:d={seconds}",
                  "-f", "lavfi", "-i", f"sine=frequency=330:sample_rate=48000:duration={seconds}",
                  # lossless: a real take is far above the product's smallest accepted /view body (VIEW_MIN_BYTES)
                  "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"], target)


_MODEL_SUFFIXES = (".safetensors", ".gguf", ".pt", ".pth", ".ckpt", ".bin", ".sft")


def _model_names(object_info: dict) -> set[str]:
    """Every model-file name the engine's own combos offer (one list served for every /models/<folder>)."""
    names: set[str] = set()
    for schema in object_info.values():
        for group in (schema.get("input") or {}).values() if isinstance(schema, dict) else ():
            for spec in (group or {}).values() if isinstance(group, dict) else ():
                options = spec[0] if isinstance(spec, list) and spec and isinstance(spec[0], list) else (
                    spec[1].get("options") if isinstance(spec, list) and len(spec) > 1 and isinstance(spec[1], dict) else None)
                for option in options or []:
                    if isinstance(option, str) and option.lower().endswith(_MODEL_SUFFIXES):
                        names.add(option.replace("\\", "/"))
    return names


def _manifest_models(workflows: Path) -> set[str]:
    """Model files the repository's workflow manifests name (``--models-from``: a fake engine that has them all)."""
    names: set[str] = set()
    for path in workflows.glob("*/manifest.json"):
        models = json.loads(path.read_text(encoding="utf-8")).get("models")
        rows = models if isinstance(models, list) else list(models.values()) if isinstance(models, dict) else []
        for row in rows:
            if isinstance(row, dict):
                name = row.get("name") or row.get("filename")
                if isinstance(name, str):
                    names.add(name)
    return names


def _is_output(cls: str) -> bool:
    return cls in ("PreviewImage", "SaveImage", "PreviewAny", "SaveVideo", "VHS_VideoCombine") or bool(re.match(r"^(Save|Preview)Audio", cls))


def _linked(graph: dict, value) -> str | None:
    return str(value[0]) if isinstance(value, list) and len(value) == 2 and str(value[0]) in graph else None


def _text_of(graph: dict, node_id: str | None, depth: int = 0) -> str | None:
    if node_id is None or depth > 6:
        return None
    inputs = graph[node_id].get("inputs", {})
    for key in ("value", "text", "string", "prompt"):
        if isinstance(inputs.get(key), str) and inputs[key].strip():
            return inputs[key]
    for value in inputs.values():
        found = _text_of(graph, _linked(graph, value), depth + 1)
        if found:
            return found
    return None


def _uploaded_size(graph: dict, node_id: str | None, out: Path, depth: int = 0) -> tuple[int, int] | None:
    """The size of the picture a LoadImage upstream of ``node_id`` loads (the fake's own upload folder)."""
    if node_id is None or depth > 8:
        return None
    node = graph[node_id]
    if node.get("class_type") == "LoadImage":
        name = re.sub(r"\s*\[(temp|input|output)\]$", "", str(node["inputs"].get("image", "")))
        for kind in ("temp", "input"):
            path = out / kind / name
            if path.is_file():
                from PIL import Image
                with Image.open(path) as picture:
                    return picture.size
        return None
    for value in node.get("inputs", {}).values():
        found = _uploaded_size(graph, _linked(graph, value), out, depth + 1)
        if found:
            return found
    return None


def _ancestors(graph: dict) -> set[str]:
    """Every node an image output (PreviewImage / SaveImage) depends on: a node the compile left unlinked never counts."""
    todo = [k for k, n in graph.items() if n.get("class_type") in ("PreviewImage", "SaveImage")]
    seen: set[str] = set()
    while todo:
        node_id = todo.pop()
        if node_id in seen or node_id not in graph:
            continue
        seen.add(node_id)
        todo.extend(linked for value in graph[node_id].get("inputs", {}).values() if (linked := _linked(graph, value)))
    return seen


def _image_size(graph: dict, node_id: str | None, out: Path, depth: int = 0) -> tuple[int, int] | None:
    """The size of the IMAGE a node gives: a loaded upload, scaled to its total pixels, or passed through."""
    if node_id is None or depth > 12:
        return None
    node = graph[node_id]
    cls, inputs = node.get("class_type"), node.get("inputs", {})
    if cls == "LoadImage":
        return _uploaded_size(graph, node_id, out)
    if cls == "ImageScaleToTotalPixels" and isinstance(inputs.get("megapixels"), (int, float)):
        size = _image_size(graph, _linked(graph, inputs.get("image")), out, depth + 1)
        if size:
            step = inputs.get("resolution_steps") if isinstance(inputs.get("resolution_steps"), int) else 1
            scale = math.sqrt(inputs["megapixels"] * 1024 * 1024 / (size[0] * size[1]))
            return max(step, round(size[0] * scale / step) * step), max(step, round(size[1] * scale / step) * step)
        return None
    for key in ("image", "images", "pixels", "images.image0", "images.image_1", "image1"):
        size = _image_size(graph, _linked(graph, inputs.get(key)), out, depth + 1)
        if size:
            return size
    return None


def _picture_size(graph: dict, out: Path) -> tuple[int, int]:
    """The size the graph asks for, read the way its nodes decide it (only nodes the image output depends on)."""
    for node in graph.values():
        inputs = node.get("inputs", {})
        if str(node.get("class_type", "")).startswith("MiniMaxH3") and isinstance(inputs.get("width"), int) and isinstance(inputs.get("height"), int):
            return inputs["width"], inputs["height"]
    used = _ancestors(graph) or set(graph)
    nodes = [(k, graph[k]) for k in graph if k in used]
    for node_id, node in nodes:
        if node.get("class_type") == "ImageScaleToTotalPixels":
            size = _image_size(graph, node_id, out)
            if size:
                return size
    for _node_id, node in nodes:
        inputs = node.get("inputs", {})
        if node.get("class_type") == "ResolutionSelector" and isinstance(inputs.get("megapixels"), (int, float)):
            a, b = map(int, str(inputs.get("aspect_ratio", "1:1")).split(" ")[0].split(":"))
            multiple = inputs.get("multiple") if isinstance(inputs.get("multiple"), int) else 16
            scale = math.sqrt(inputs["megapixels"] * 1024 * 1024 / (a * b))
            return max(16, round(a * scale / multiple) * multiple), max(16, round(b * scale / multiple) * multiple)
    for _node_id, node in nodes:
        inputs = node.get("inputs", {})
        if isinstance(inputs.get("width"), int) and isinstance(inputs.get("height"), int) and "Latent" in node.get("class_type", ""):
            return inputs["width"], inputs["height"]
    for _node_id, node in nodes:  # sizes taken from a picture: GetImageSize, ReferenceMultiLatent "keep resolution", PH3
        cls, inputs = node.get("class_type"), node.get("inputs", {})
        key = {"GetImageSize": "image", "ReferenceMultiLatent": "images.image0", "PH3ImageConditioning": "images.image_1"}.get(cls)
        if key and (cls != "ReferenceMultiLatent" or str(inputs.get("resolution", "")).startswith("keep")):
            size = _image_size(graph, _linked(graph, inputs.get(key)), out)
            if size:
                return size
    for node_id, node in nodes:
        if node.get("class_type") == "LoadImage":
            size = _uploaded_size(graph, node_id, out)
            if size:
                return size
    return 512, 512


H3_WINDOW = 39  # the held window of an H3 continuation pin (frames), trimmed from the delivered take


def _h3_pins(graph: dict) -> list[dict]:
    """The continuation pins of an H3 graph: place (before/after) and the staged take each one holds."""
    pins = []
    for node in graph.values():
        if node.get("class_type") != "H3MCtxPinSpec":
            continue
        inputs = node.get("inputs", {})
        loader = None
        for value in inputs.values():
            linked = _linked(graph, value)
            if linked is not None and graph[linked].get("class_type") == "H3LoadMCtx":
                loader = graph[linked]
        if loader is None:  # the spec is linked from the apply node: find the loader that feeds the same apply input
            loaders = [n for n in graph.values() if n.get("class_type") == "H3LoadMCtx"]
            loader = loaders[min(len(pins), len(loaders) - 1)] if loaders else None
        pins.append({"place": inputs.get("place", "before"), "clip": (loader or {}).get("inputs", {}).get("clip")})
    return pins


def _h3_raw_frames(graph: dict) -> int | None:
    for node in graph.values():
        inputs = node.get("inputs", {})
        if str(node.get("class_type", "")).startswith("MiniMaxH3") and isinstance(inputs.get("length"), int) and inputs["length"] > 0:
            return inputs["length"]
    return None


def _write_sidecar(graph: dict, video: Path, width: int, height: int, out: Path) -> None:
    """The take's ``.mctx.safetensors`` beside it: a safetensors header only (``mctx_v1`` metadata, no tensor), whose
    ``self_id`` is the mp4's SHA-256, as H3TrimAndSaveVideoWithMCtx writes it (generation/h3_mctx.py reads the header)."""
    import hashlib
    import struct
    raw = _h3_raw_frames(graph) or 97
    pins = _h3_pins(graph)
    head = H3_WINDOW if any(p["place"] == "before" for p in pins) else 0
    tail = H3_WINDOW if any(p["place"] == "after" for p in pins) else 0
    rows = []
    for pin in pins:
        source = out / "output" / str(pin["clip"] or "")
        sid = hashlib.sha256(source.read_bytes()).hexdigest() if source.is_file() else "0" * 64
        rows.append({"source_id": sid, "source_kind": "clip", "source_start": 0, "source_frames": H3_WINDOW,
                     "place": pin["place"], "mode": "masked" if pin["place"] == "before" else "both"})
    relation = "extends" if [p["place"] for p in pins] == ["before"] else "prepends" if [p["place"] for p in pins] == ["after"] else ""
    meta = {"format": "mctx_v1", "self_id": hashlib.sha256(video.read_bytes()).hexdigest(),
            "parent_id": rows[0]["source_id"] if rows else "", "relation": relation, "parent_join_frame": str(head),
            "width": str(width), "height": str(height), "fps": "24", "raw_frames": str(raw),
            "pinned_head_frames": str(head), "pinned_tail_frames": str(tail), "delivered_frames": str(raw - head - tail),
            "pins": json.dumps(rows)}
    header = json.dumps({"__metadata__": meta}).encode()
    video.with_name(video.stem + ".mctx.safetensors").write_bytes(struct.pack("<Q", len(header)) + header)


def _seconds(graph: dict) -> float:
    raw = _h3_raw_frames(graph)  # an H3 video node: length in frames at 24 fps, less the held windows a continuation trims
    if raw is not None:
        return max(1, raw - H3_WINDOW * len(_h3_pins(graph))) / 24.0
    for node in graph.values():
        inputs = node.get("inputs", {})
        title = str((node.get("_meta") or {}).get("title", "")).lower()
        if "duration" in title and isinstance(inputs.get("value"), (int, float)) and 0 < inputs["value"] <= 120:
            return float(inputs["value"])
    for node in graph.values():
        inputs = node.get("inputs", {})
        for key in ("seconds", "duration", "seconds_total", "length_seconds"):
            if isinstance(inputs.get(key), (int, float)) and not isinstance(inputs.get(key), bool) and 0 < inputs[key] <= 120:
                return float(inputs[key])
    return 2.0


def _multipart(raw: bytes, ctype: str) -> tuple[dict[str, str], str | None, bytes]:
    """ComfyUI's /upload/image form: text fields (type, subfolder, overwrite) and one file part named image."""
    match = re.search(r"boundary=([^;]+)", ctype)
    fields: dict[str, str] = {}
    name, data = None, b""
    if not match:
        return fields, name, data
    for part in raw.split(b"--" + match.group(1).strip().strip('"').encode())[1:]:
        if part.startswith(b"--"):
            break
        head, _, body = part.partition(b"\r\n\r\n")
        body = body[:-2] if body.endswith(b"\r\n") else body
        field = re.search(rb'name="([^"]+)"', head)
        filename = re.search(rb'filename="([^"]+)"', head)
        if filename:
            name, data = filename.group(1).decode("utf-8", "replace"), body
        elif field:
            fields[field.group(1).decode()] = body.decode("utf-8", "replace")
    return fields, name, data


def make_handler(engine: Engine):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # quiet
            pass

        def _send(self, status: int, body, ctype: str = "application/json") -> None:
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _count(self, method: str) -> str:
            path = urlsplit(self.path).path
            key = f"{method} " + ("/object_info/<class>" if path.startswith("/object_info/") else
                                  "/history/<id>" if path.startswith("/history/") else path)
            with engine.lock:
                engine.counts[key] += 1
                if path.startswith(FORBIDDEN) or (method == "POST" and path in ("/queue", "/history")):
                    engine.forbidden[f"{method} {path}"] += 1
            return path

        def do_GET(self):  # noqa: N802
            path = self._count("GET")
            query = parse_qs(urlsplit(self.path).query)
            if path == "/system_stats":
                return self._send(200, engine.system_stats)
            if path == "/object_info":
                return self._send(200, engine.object_info)
            if path.startswith("/object_info/"):
                name = path.split("/", 2)[2]
                from urllib.parse import unquote
                name = unquote(name)
                return self._send(200, {name: engine.object_info[name]} if name in engine.object_info else {})
            if path == "/queue":
                return self._send(200, engine.queue_view())
            if path == "/features":
                return self._send(200, {"supports_preview_metadata": False})
            if path.startswith("/models/"):
                return self._send(200, sorted(engine.model_files))
            if path == "/models":
                return self._send(200, ["checkpoints", "diffusion_models", "text_encoders", "vae", "loras", "omnivoice"])
            if path == "/history":
                with engine.lock:
                    return self._send(200, copy.deepcopy(engine.history))
            if path.startswith("/history/"):
                pid = path.split("/", 2)[2]
                with engine.lock:
                    return self._send(200, {pid: copy.deepcopy(engine.history[pid])} if pid in engine.history else {})
            if path == "/view":
                kind = (query.get("type") or ["output"])[0]
                sub = (query.get("subfolder") or [""])[0]
                name = (query.get("filename") or [""])[0]
                if not name or "/" in name or "\\" in name or ".." in (name, sub) or kind not in ("temp", "output", "input"):
                    return self._send(400, {"error": "bad view"})
                target = engine.out / kind / sub / name if sub else engine.out / kind / name
                if not target.is_file():
                    return self._send(404, {"error": "not found"})
                ctype = {".png": "image/png", ".mp4": "video/mp4", ".flac": "audio/flac"}.get(target.suffix, "application/octet-stream")
                return self._send(200, target.read_bytes(), ctype)
            if path == "/fake/stats":
                with engine.lock:
                    return self._send(200, {"counts": dict(engine.counts), "forbidden": dict(engine.forbidden),
                                            "prompts": list(engine.prompts), "version": engine.version,
                                            "staged_deletes": engine.staged_deletes})
            return self._send(404, {"error": "not found"})

        def do_POST(self):  # noqa: N802
            path = self._count("POST")
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b""
            if path == "/prompt":
                try:
                    body = json.loads(raw or b"{}")
                except ValueError:
                    return self._send(400, {"error": "bad json"})
                answer = engine.submit(body)
                return self._send(400 if "error" in answer else 200, answer)
            if path.startswith("/upload/"):
                fields, name, data = _multipart(raw, self.headers.get("Content-Type", ""))
                if name is None:
                    return self._send(400, {"error": "no file part"})
                kind = fields.get("type") if fields.get("type") in ("temp", "input", "output") else "input"
                sub = fields.get("subfolder", "")
                target = engine.out / kind / sub / name if sub else engine.out / kind / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                return self._send(200, {"name": name, "subfolder": sub, "type": engine.upload_answer_type or kind})
            if path == "/obvpm/h3/delete_take":  # the H3 node pack's own route: removes a staged take pair it was given
                body = json.loads(raw or b"{}")
                rel = str(body.get("path") or "")
                removed = []
                if rel.startswith("studio-h3/staged/") and ".." not in rel:
                    for name in (rel, rel[:-4] + ".mctx.safetensors"):
                        target = engine.out / "output" / name
                        if target.is_file():
                            target.unlink()
                            removed.append(name)
                with engine.lock:
                    engine.staged_deletes += 1
                return self._send(200, {"removed": removed})
            if path == "/fake/stop":  # the test helper stops its own fake
                self._send(200, {"stopping": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
            if path == "/fake/foreign":
                body = json.loads(raw or b"{}")
                engine.seed_foreign(int(body.get("pending", 0)), float(body.get("drain_seconds", 5)))
                return self._send(200, engine.queue_view())
            return self._send(200, {})  # /interrupt, /free, POST /queue: answered, counted as forbidden

    return Handler


def load_object_info(path: Path, megapixels_step: float | None) -> dict:
    info = json.loads(path.read_text(encoding="utf-8"))
    if megapixels_step is not None:
        # The recorded-engine variant: ResolutionSelector.megapixels gets the given step (0.1 = what ComfyUI 0.41/0.44
        # answered and the Create manifests pin); every other node keeps the live schema.
        for schema in [info.get("ResolutionSelector") or {}]:
            for group in (schema.get("input") or {}).values():
                if isinstance(group, dict) and isinstance(group.get("megapixels"), list) and len(group["megapixels"]) > 1 \
                        and isinstance(group["megapixels"][1], dict) and "step" in group["megapixels"][1]:
                    group["megapixels"][1]["step"] = megapixels_step
    return info


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--object-info", type=Path, required=True)
    parser.add_argument("--version", default="0.45.0")
    parser.add_argument("--system-stats", type=Path, default=None, help="a recorded /system_stats answer to serve")
    parser.add_argument("--models-from", type=Path, default=None, help="workflows folder: list every model its manifests name")
    parser.add_argument("--drop-model", action="append", default=[], help="a model file the fake does NOT have")
    parser.add_argument("--upload-answer-type", default=None, help="fault switch: /upload/image answers this folder type")
    parser.add_argument("--megapixels-step", type=float, default=None)
    parser.add_argument("--out", type=Path, required=True, help="folder for the fake outputs")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--job-seconds", type=float, default=0.5)
    parser.add_argument("--pending", type=int, default=0, help="foreign prompts pending at start")
    parser.add_argument("--drain-seconds", type=float, default=6.0)
    args = parser.parse_args()
    if 47984 <= args.port <= 47990 or args.port == 8188:
        raise SystemExit("port reserved")
    engine = Engine(load_object_info(args.object_info, args.megapixels_step), args.version, args.out, args.ffmpeg,
                    args.job_seconds, args.pending, args.drain_seconds)
    engine.upload_answer_type = args.upload_answer_type
    if args.models_from is not None:
        engine.model_files |= _manifest_models(args.models_from)
    for name in args.drop_model:
        engine.model_files.discard(name)
    if args.system_stats is not None:  # a recorded /system_stats answer; its comfyui_version is replaced by --version
        stats = json.loads(args.system_stats.read_text(encoding="utf-8"))
        stats["system"]["comfyui_version"] = args.version
        engine.system_stats = stats
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(engine))
    print(f"fake ComfyUI {args.version} on http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
