"""Real local proof of H3 take continuation through the Suite's own routes (lane fs-obvb item 7).

  python scripts/h3_continuation_proof.py --out DIR [--dry-run] [--steps N]

One root take (minimax-h3-t2v-sampling-v2, 0.5 MP 16:9 = 960x544) and a second root take, then extend and prepend of the
first and a bridge first -> second, each submitted and polled through /submit and
/generation/poll of the repository backend, exactly as the Shoot pane sends them.  Local ComfyUI
only; refuses to submit unless ComfyUI's queue is empty.  Writes DIR/proof.json.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import secrets
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.backend.helpers import load_repository_plugin_api  # noqa: E402

COMFY = "http://127.0.0.1:8188"
PROVIDER = "comfyui-local"


def comfy_queue() -> dict:
    with urllib.request.urlopen(COMFY + "/queue", timeout=5) as response:
        return json.load(response)


def comfy_idle() -> bool:
    queue = comfy_queue()
    return not queue.get("queue_running") and not queue.get("queue_pending")


async def run(args: argparse.Namespace) -> int:
    import httpx
    from fastapi import FastAPI

    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    api = load_repository_plugin_api()
    app = FastAPI()
    app.include_router(api.router)
    log: dict = {"started": time.strftime("%Y-%m-%d %H:%M:%S"), "takes": {}}
    reuse = {}
    if args.reuse:
        reuse = {k: v for k, v in json.loads(Path(args.reuse).read_text(encoding="utf-8"))["takes"].items() if v.get("status") == "ready"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=600) as http:
        catalog = (await http.get("/generation/catalog")).json()
        targets = {t["id"]: t for p in catalog.get("providers", []) if p.get("id") == PROVIDER for t in p.get("targets", [])}
        wanted = ["minimax-h3-t2v-sampling-v2", "minimax-h3-extend-mctx-v1", "minimax-h3-prepend-mctx-v1", "minimax-h3-bridge-mctx-v1"]
        log["catalog"] = {tid: [c["id"] for c in targets[tid]["controls"]] if tid in targets else None for tid in wanted}
        health = {}
        for tid in wanted:
            body = {"provider_id": PROVIDER, "target_id": tid}
            health[tid] = (await http.post("/generation/health", json=body)).json()
        log["health"] = {tid: {k: v for k, v in h.items() if k in ("state", "reason_code", "error", "checks")} for tid, h in health.items()}
        print(json.dumps({"catalog": log["catalog"], "health": log["health"]}, indent=1)[:4000])
        if args.dry_run:
            (out / "proof.json").write_text(json.dumps(log, indent=1), encoding="utf-8")
            return 0

        async def take(name: str, target: str, take_args: dict) -> dict:
            if name in reuse:
                log["takes"][name] = reuse[name]
                print(name, "reused", reuse[name]["job"], flush=True)
                return reuse[name]
            waited = 0
            while not comfy_idle():  # someone else's job (the artist or another lane): wait, never touch it
                if waited >= 1800:
                    raise SystemExit(f"ComfyUI stayed busy before {name} - not submitting.")
                await asyncio.sleep(15)
                waited += 15
            started = time.time()
            body = {"schema": "studio.generation-request/1", "provider_id": PROVIDER, "target_id": target,
                    "args": take_args, "client_request_id": "proof-" + secrets.token_hex(8),
                    "save_to": str(out), "requested_basename": f"{name}.mp4", "approved_roots": [str(out)]}
            receipt = (await http.post("/submit", json=body)).json()
            details = receipt.get("details") or {}
            job = details.get("id")
            print(name, "submit:", json.dumps(receipt)[:1500], flush=True)
            if not job:
                log["takes"][name] = {"receipt": receipt}
                raise SystemExit(f"{name}: submit refused")
            state = details.get("status")
            while state not in {"ready", "failed", "cancelled"}:
                await asyncio.sleep(10)
                polled = (await http.post("/poll", json={"id": job})).json()
                details = polled.get("details") or details
                state = details.get("status")
                if time.time() - started > 3600:
                    raise SystemExit(f"{name}: no result after an hour")
            record = {"target": target, "job": job, "status": state, "seconds": round(time.time() - started, 1),
                      "saved_path": details.get("saved_path"),
                      **{k: details.get(k) for k in ("mctx", "mctx_state", "continuation", "motion_activity", "motion_relative", "barely_moves", "frozen")}}
            log["takes"][name] = record
            (out / "proof.json").write_text(json.dumps(log, indent=1), encoding="utf-8")
            print(name, "->", json.dumps(record)[:600], flush=True)
            if state != "ready":
                raise SystemExit(f"{name}: {state}: {details.get('error') or details.get('message')}")
            return record

        common = {"seed": 101, "steps": args.steps}
        root_args = {"prompt": "[Shot 1] A woman in a red coat walks along a rainy city street at night, neon signs reflecting in puddles. Ambient rain and distant traffic.",
                     "duration_seconds": 5, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5,
                     "sampler_name": "res_multistep", "scheduler": "simple", **common}
        root_args = {k: v for k, v in root_args.items() if k in log["catalog"]["minimax-h3-t2v-sampling-v2"]}
        a = await take("A_root", "minimax-h3-t2v-sampling-v2", root_args)
        b_args = dict(root_args, prompt="[Shot 1] The same woman in a red coat stands under a shop awning on the rainy street at night and looks up. Ambient rain.", seed=202)
        b = await take("B_root", "minimax-h3-t2v-sampling-v2", b_args)
        cont = {"duration_seconds": 3, "sampler_name": "res_multistep", "scheduler": "simple", **common}
        await take("A_extend", "minimax-h3-extend-mctx-v1", {**cont, "prompt": "[Shot 1] She keeps walking and turns the corner; rain keeps falling.", "source": a["saved_path"]})
        await take("A_prepend", "minimax-h3-prepend-mctx-v1", {**cont, "prompt": "[Shot 1] She steps out of a doorway onto the rainy street.", "source": a["saved_path"]})
        await take("AB_bridge", "minimax-h3-bridge-mctx-v1", {**cont, "prompt": "[Shot 1] She slows down and walks towards the shop awning.", "source": a["saved_path"], "target": b["saved_path"]})
    log["finished"] = time.strftime("%Y-%m-%d %H:%M:%S")
    (out / "proof.json").write_text(json.dumps(log, indent=1), encoding="utf-8")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--steps", type=int, default=20)
    parser.add_argument("--reuse", help="an earlier proof.json: its ready takes are not made again")
    return asyncio.run(run(parser.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
