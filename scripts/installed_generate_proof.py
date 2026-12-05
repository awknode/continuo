"""Generate one image through the INSTALLED backend, on the real profile, in scratch.

Every earlier proof loaded the backend from the checkout, where the repository
layout hides install-only gaps (the Krea recipe was never installed and every
live Generate failed while all proofs passed). This one imports plugin_api.py
from %LOCALAPPDATA%/hermes/plugins/film-suite/dashboard - the same file the
running app serves - and drives the same four routes the Image pane calls.

Refuses to submit unless ComfyUI's queue is empty (the user works in it too).
"""
import asyncio, importlib.util, json, os, secrets, sys, urllib.request
from pathlib import Path

_HERMES = Path(os.environ.get("HERMES_HOME") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes")
INSTALLED = _HERMES / "plugins" / "film-suite" / "dashboard" / "plugin_api.py"
HERMES_AGENT = Path(os.environ.get("HERMES_AGENT_ROOT") or _HERMES / "hermes-agent")


def comfy_idle() -> bool:
    with urllib.request.urlopen("http://127.0.0.1:8188/queue", timeout=5) as r:
        q = json.load(r)
    return not q.get("queue_running") and not q.get("queue_pending")


async def main() -> int:
    if not comfy_idle():
        print("ComfyUI is busy - not submitting.")
        return 2
    sys.path.insert(0, str(HERMES_AGENT))
    spec = importlib.util.spec_from_file_location("film_suite_installed_probe", INSTALLED)
    api = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = api
    spec.loader.exec_module(api)
    print("backend    :", Path(api.__file__).resolve())

    import httpx
    from fastapi import FastAPI

    app = FastAPI(); app.include_router(api.router)
    base = {"schema": "studio.image-producer-operation/1", "owner_scope": "film_owner:scratch"}
    checks = {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=60) as http:
        r = await http.post("/projects/image-producer/submit", json={
            **base, "kind": "image_producer_submit", "operation_id": "imgop_" + secrets.token_hex(16),
            "prompt": "a single red apple on a wooden table, soft window light, photographic",
            "seed": 42, "width": 1024, "height": 1024,
        })
        body = r.json(); print("submit     :", str(body)[:200])
        checks["generate starts (installed backend)"] = "error" not in body
        job_id = body.get("image_producer_job_id")
        state = body.get("state")
        for _ in range(120 if job_id else 0):
            if state in {"ready", "failed", "cancelled", "provider_failed"}:
                break
            await asyncio.sleep(2)
            s = (await http.post("/projects/image-producer/status", json={
                **base, "kind": "image_producer_status", "image_producer_job_id": job_id})).json()
            if "error" in s:
                print("status     :", s); break
            state = s.get("state")
        print("state      :", state)
        checks["the run finishes"] = state == "ready"

    print()
    for k, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {k}")
    ok = all(checks.values())
    print("\nINSTALLED GENERATE PROOF:", "OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
