"""Generate through the INSTALLED backend with explicit render_specs (Turbo, then Raw + LoRA).

Imports plugin_api.py from %LOCALAPPDATA%/hermes/plugins/film-suite/dashboard,
drives submit -> status -> picture -> keep, saves each picture next to this run's
log and checks that the render_spec read back equals the one submitted.
Refuses to submit unless ComfyUI's queue is empty; one job at a time.

    python scripts/installed_render_spec_proof.py OUT_DIR [turbo|raw|both]
"""
import asyncio, base64, importlib.util, json, os, secrets, sys, urllib.request
from pathlib import Path

_HERMES = Path(os.environ.get("HERMES_HOME") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes")
INSTALLED = _HERMES / "plugins" / "film-suite" / "dashboard" / "plugin_api.py"
HERMES_AGENT = Path(os.environ.get("HERMES_AGENT_ROOT") or _HERMES / "hermes-agent")
PROMPT = "A red apple on a plain table"

SPECS = {
    "turbo": {"schema": "studio.krea2-render-spec/1", "profile": "turbo", "steps": 8, "cfg": 1.0,
              "sampler": "euler", "scheduler": "simple", "width": 1024, "height": 1024, "seed": 42,
              "batch_size": 1, "negative": "", "loras": []},
    "raw": {"schema": "studio.krea2-render-spec/1", "profile": "raw", "steps": 40, "cfg": 3.5,
            "sampler": "euler", "scheduler": "simple", "width": 1024, "height": 1024, "seed": 42,
            "batch_size": 1, "negative": "",
            "loras": [{"file": "krea2/krea2-style-a.safetensors", "strength": 0.48}]},
}


def comfy_idle() -> bool:
    with urllib.request.urlopen("http://127.0.0.1:8188/queue", timeout=5) as r:
        q = json.load(r)
    return not q.get("queue_running") and not q.get("queue_pending")


async def run_one(http, base, name, spec, out: Path) -> dict:
    checks = {}
    if not comfy_idle():
        print(f"[{name}] ComfyUI busy - not submitting"); return {f"{name}: comfy idle": False}
    prompt = PROMPT + (" Grainy film still with coloured light." if spec["loras"] else "")
    r = await http.post("/projects/image-producer/submit", json={
        **base, "kind": "image_producer_submit", "operation_id": "imgop_" + secrets.token_hex(16),
        "prompt": prompt, "seed": spec["seed"], "width": spec["width"], "height": spec["height"],
        "render_spec": spec})
    body = r.json(); print(f"[{name}] submit:", str(body)[:300])
    checks[f"{name}: submit accepted"] = r.status_code < 400 and "error" not in body
    job = body.get("image_producer_job_id"); state = body.get("state"); status = body
    for _ in range(300 if job else 0):
        if state in {"ready", "published", "failed", "cancelled", "provider_failed"}:
            break
        await asyncio.sleep(2)
        status = (await http.post("/projects/image-producer/status", json={
            **base, "kind": "image_producer_status", "image_producer_job_id": job})).json()
        if "error" in status:
            print(f"[{name}] status:", status); break
        state = status.get("state")
    print(f"[{name}] state:", state)
    checks[f"{name}: run finishes ready"] = state in {"ready", "published"}
    back = status.get("render_spec")
    same = back == spec
    if not same:
        print(f"[{name}] render_spec read back:", json.dumps(back))
    checks[f"{name}: status returns the submitted render_spec"] = same
    if state in {"ready", "published"}:
        p = (await http.post("/projects/image-producer/picture", json={
            **base, "kind": "image_producer_picture", "image_producer_job_id": job})).json()
        data = base64.b64decode(p.get("data_base64") or b"")
        f = out / f"{name}.png"; f.write_bytes(data)
        print(f"[{name}] picture: {f} {len(data)} bytes {p.get('width')}x{p.get('height')}")
        checks[f"{name}: picture > 100 KB at requested size"] = len(data) > 100_000 and p.get("width") == spec["width"]
        k = (await http.post("/projects/image-producer/keep", json={
            **base, "kind": "image_producer_keep", "image_producer_job_id": job,
            "name": f"proof {name} {secrets.token_hex(3)}"})).json()
        print(f"[{name}] keep:", str(k)[:200])
        checks[f"{name}: keep works"] = "error" not in k
    return checks


async def main() -> int:
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    which = sys.argv[2] if len(sys.argv) > 2 else "both"
    sys.path.insert(0, str(HERMES_AGENT))
    spec_ = importlib.util.spec_from_file_location("film_suite_installed_probe", INSTALLED)
    api = importlib.util.module_from_spec(spec_); sys.modules[spec_.name] = api
    spec_.loader.exec_module(api)
    print("backend:", Path(api.__file__).resolve())
    import httpx
    from fastapi import FastAPI
    app = FastAPI(); app.include_router(api.router)
    base = {"schema": "studio.image-producer-operation/1", "owner_scope": "film_owner:scratch"}
    checks = {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=120) as http:
        for name in (["turbo", "raw"] if which == "both" else [which]):
            checks.update(await run_one(http, base, name, SPECS[name], out))
            if not checks.get(f"{name}: run finishes ready"):
                break
    print()
    for k, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {k}")
    ok = bool(checks) and all(checks.values())
    print("\nINSTALLED RENDER_SPEC PROOF:", "OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
