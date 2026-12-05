"""Real local proof of the H3 inspector controls through the Suite's own routes (lane w2-h3ctl item 4).

  python scripts/h3_controls_proof.py --out DIR [--dry-run] [--only NAME,...] [--reuse DIR/proof.json]

Short Frames takes (text only, 4 s = 107 frames, 0.5 MP 16:9 = 960x544, 8 steps) submitted and polled
through /submit and /poll of the repository backend, exactly as the Video page sends them: default,
turbo off, sandwich recipe, one user LoRA, sage vs comfy_kitchen attention, t8 cache and count 2.
Local ComfyUI only; waits until ComfyUI's queue is empty before each submit (never touches other
jobs).  Writes DIR/proof.json with prompt id, seconds and ffprobe facts per take.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import secrets
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.backend.helpers import load_repository_plugin_api  # noqa: E402

COMFY = "http://127.0.0.1:8188"
PROVIDER = "comfyui-local"
TARGET = "minimax-h3-frames-v1"
FFPROBE = "C:/ffmpeg/bin/ffprobe.exe"
BASE = {"prompt": "[Shot 1] A red kite rises over a windy beach at dusk, waves rolling in. Wind and surf.",
        "duration_seconds": 4, "seed": 4242, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5,
        "steps": 8, "sampler_name": "er_sde", "scheduler": "beta"}
RUNS = {
    "default": {},
    "turbo_off": {"turbo": False},
    "sandwich": {"recipe": "sandwich"},
    "user_lora": {"loras": [{"file": "H3-motion-style-a.safetensors", "strength": 0.8}]},
    "attention_sage": {"attention": "sage"},
    "attention_kitchen": {"attention": "comfy_kitchen"},
    "cache_t8": {"cache": "t8"},
    "count_2": {"count": 2},
    # T8 cached 0 of 8 forwards at 8 steps (identical take); the pinned 12 steps decide whether it caches at all.
    "default_12": {"steps": 12},
    "cache_t8_12": {"steps": 12, "cache": "t8"},
}


def comfy_idle() -> bool:
    with urllib.request.urlopen(COMFY + "/queue", timeout=5) as response:
        queue = json.load(response)
    return not queue.get("queue_running") and not queue.get("queue_pending")


def probe(path: str) -> dict:
    out = subprocess.run([FFPROBE, "-v", "error", "-count_frames", "-show_entries",
                          "stream=codec_type,codec_name,width,height,nb_read_frames,avg_frame_rate,sample_rate,channels:format=duration,size",
                          "-of", "json", path], capture_output=True, text=True, timeout=300)
    data = json.loads(out.stdout or "{}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), {})
    audio = next((s for s in streams if s.get("codec_type") == "audio"), {})
    return {"width": video.get("width"), "height": video.get("height"), "frames": int(video.get("nb_read_frames") or 0),
            "fps": video.get("avg_frame_rate"), "video_codec": video.get("codec_name"), "audio_codec": audio.get("codec_name"),
            "audio_rate": audio.get("sample_rate"), "duration": float(data.get("format", {}).get("duration") or 0),
            "bytes": int(data.get("format", {}).get("size") or 0)}


async def run(args: argparse.Namespace) -> int:
    import httpx
    from fastapi import FastAPI

    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    api = load_repository_plugin_api()
    app = FastAPI()
    app.include_router(api.router)
    proof_path = out / "proof.json"
    log: dict = json.loads(proof_path.read_text(encoding="utf-8")) if proof_path.exists() else {"takes": {}}
    log["started"] = time.strftime("%Y-%m-%d %H:%M:%S")
    only = set(args.only.split(",")) if args.only else set(RUNS)

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=900) as http:
        log["health"] = (await http.post("/generation/health", json={"provider_id": PROVIDER, "target_id": TARGET})).json()
        controls = (await http.post("/generation/h3/controls", json={})).json()
        log["controls_live"] = {c["id"]: ({o["value"]: o["state"] + (f" ({o['reason']})" if o.get("reason") else "") for o in c["options"]}
                                          if "options" in c else c.get("state")) for c in controls.get("controls", [])}
        log["lora_files"] = (next((c for c in controls.get("controls", []) if c["id"] == "loras"), {}) or {}).get("files")
        print(json.dumps({"health": {k: log["health"].get(k) for k in ("state", "reason_code")}, "controls": log["controls_live"],
                          "loras": log["lora_files"]}, indent=1), flush=True)
        if args.dry_run:
            proof_path.write_text(json.dumps(log, indent=1), encoding="utf-8")
            return 0

        async def wait_idle(name: str) -> None:
            waited = 0
            while not comfy_idle():  # the artist's or another lane's job: wait, never touch it
                if waited >= 3600:
                    raise SystemExit(f"ComfyUI stayed busy before {name} - not submitting.")
                await asyncio.sleep(15)
                waited += 15

        async def follow(job: str, started: float) -> dict:
            state, details = None, {}
            while state not in {"ready", "failed", "cancelled"}:
                await asyncio.sleep(8)
                polled = (await http.post("/poll", json={"id": job})).json()
                details = polled.get("details") or details
                state = details.get("status")
                if time.time() - started > 3600:
                    raise SystemExit(f"{job}: no result after an hour")
            return details

        for name, extra in RUNS.items():
            if name not in only or log["takes"].get(name, {}).get("status") == "ready":
                continue
            await wait_idle(name)
            started = time.time()
            body = {"schema": "studio.generation-request/1", "provider_id": PROVIDER, "target_id": TARGET,
                    "args": {**BASE, **extra}, "client_request_id": "h3ctl-" + name + "-" + secrets.token_hex(4),
                    "save_to": str(out), "requested_basename": f"{name}.mp4", "approved_roots": [str(out)]}
            receipt = (await http.post("/submit", json=body)).json()
            print(name, "submit:", json.dumps(receipt)[:800], flush=True)
            jobs = [t["id"] for t in receipt["batch"]["takes"]] if "batch" in receipt else [(receipt.get("details") or {}).get("id")]
            if not jobs[0]:
                log["takes"][name] = {"status": "refused", "receipt": receipt}
                proof_path.write_text(json.dumps(log, indent=1), encoding="utf-8")
                continue
            records = []
            for index in range(len(jobs)):
                if jobs[index] is None:  # a later take of a count request starts once the previous one ended
                    again = (await http.post("/submit", json=body)).json()
                    jobs[index] = again["batch"]["takes"][index]["id"]
                take_started = time.time()
                details = await follow(jobs[index], take_started)
                record = {"job": jobs[index], "prompt_id": details.get("provider_job_id"), "status": details.get("status"),
                          "seconds": round(time.time() - take_started, 1), "saved_path": details.get("saved_path"),
                          "reason_code": details.get("reason_code"),
                          **{k: details.get(k) for k in ("controls", "batch", "canvas", "effective_frames", "motion_activity", "freeze_check")}}
                if record["saved_path"]:
                    record["ffprobe"] = probe(record["saved_path"])
                records.append(record)
                print(name, index, "->", json.dumps(record)[:700], flush=True)
            log["takes"][name] = {"args": extra, "status": "ready" if all(r["status"] == "ready" for r in records) else "failed",
                                  "seconds_total": round(time.time() - started, 1), "takes": records}
            proof_path.write_text(json.dumps(log, indent=1), encoding="utf-8")
    log["finished"] = time.strftime("%Y-%m-%d %H:%M:%S")
    proof_path.write_text(json.dumps(log, indent=1), encoding="utf-8")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--only", help="comma-separated run names")
    return asyncio.run(run(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
