"""'Continue without a project' on a COPY of the real profile.

The walkthrough opens the composition root itself, so it cannot see the case
the user actually hit: the app started, no project was ever opened, and the
Image pane asked for scratch work. Here nothing opens the root except the
scratch routes themselves.
"""

from __future__ import annotations

import asyncio
import os
import secrets
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / "tests" / "backend"))


async def main() -> int:
    home = (Path(os.environ["LOCALAPPDATA"]) / "Temp" / "real-profile-test").resolve()
    if not (home / "plugin-data" / "film-suite" / "path-identity.key").exists():
        print("profile copy missing - create it first")
        return 2

    from helpers import load_repository_plugin_api

    api = load_repository_plugin_api()
    composition = next(
        m for n, m in sys.modules.items()
        if n.endswith("composition_root") and hasattr(m, "ImageFilmCompositionRoot")
    )
    boundary = next(
        m for n, m in sys.modules.items()
        if n.endswith("path_boundary") and hasattr(m, "ensure_private_node")
    )
    data = home / "plugin-data" / "film-suite"
    for node in (home, home / "plugin-data", data):
        boundary.ensure_private_node(node, directory=True)
    boundary.ensure_private_node(data / "path-identity.key", directory=False)

    composition._active_hermes_home = lambda: home
    api._active_hermes_home = lambda: home
    api._IMAGE_FILM_ROOT = None  # the app just started; no project was opened

    # Diagnosis: the route maps every unknown exception to a generic code.
    # Record the real one so a failure names its cause.
    _original = api._image_film_error_response
    def _loud(exc):
        import traceback
        print("  cause:", "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))[-1800:])
        return _original(exc)
    api._image_film_error_response = _loud

    import httpx
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(api.router)
    transport = httpx.ASGITransport(app=app)
    checks: dict[str, bool] = {}
    base = {"schema": "studio.image-producer-operation/1", "owner_scope": "film_owner:scratch"}

    async with httpx.AsyncClient(transport=transport, base_url="http://t", timeout=30) as http:
        catalog = await http.post("/projects/image-producer/contexts",
                                  json={**base, "kind": "image_producer_contexts"})
        body = catalog.json()
        print(f"catalog    : HTTP {catalog.status_code} {str(body)[:120]}")
        checks["scratch catalog with no project ever opened"] = "error" not in body

        if os.environ.get("SCRATCH_PROOF_NO_GENERATE"):
            print("generate   : skipped (ComfyUI not confirmed idle)")
            op = None
        else:
            op = "imgop_" + secrets.token_hex(16)
        submit = None if op is None else await http.post("/projects/image-producer/submit", json={
            **base, "kind": "image_producer_submit", "operation_id": op,
            "prompt": "a plain grey sphere on a white floor", "seed": 7,
            "width": 1024, "height": 1024,
        })
        if submit is not None:
            body = submit.json()
            print(f"submit     : HTTP {submit.status_code} {str(body)[:120]}")
            checks["scratch generate with no project ever opened"] = "error" not in body
            job_id = body.get("image_producer_job_id")

        state = None
        for _ in range(90 if op else 0):
            status = await http.post("/projects/image-producer/status", json={
                **base, "kind": "image_producer_status", "image_producer_job_id": job_id,
            })
            sbody = status.json()
            if "error" in sbody or status.status_code != 200:
                print(f"status     : HTTP {status.status_code} {sbody}")
            state = (sbody.get("job") or sbody).get("state") if isinstance(sbody, dict) else None
            if "error" in sbody or state in {"ready", "failed", "cancelled", "provider_failed"}:
                break
            await asyncio.sleep(2)
        if op:
            print(f"generated  : state={state}")
            checks["the scratch run finishes"] = state == "ready"

    print()
    for name, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {name}")
    ok = all(checks.values())
    print("\nSCRATCH-FIRST PROOF:", "OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
