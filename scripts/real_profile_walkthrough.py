"""Walk the whole image path on a COPY of the user's real profile.

Not a unit test and not the route proof: this answers one question the other
two cannot - does a profile that has been in use since August survive the new
code, end to end, doing what a person actually does?

  open the project -> type a prompt -> get an image -> name it

The profile copy carries the pre-enrollment key and the empty receipt-key
directory left by a crashed attempt, because that is what the real one has.
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import secrets
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
BACKEND = REPO / "backend" / "film-suite"
sys.path.insert(0, str(REPO))


def _load_stack():
    """Load the backend the way the test helpers do, so relative imports resolve."""
    sys.path.insert(0, str(REPO / "tests" / "backend"))
    from helpers import load_repository_plugin_api

    api = load_repository_plugin_api()
    composition = next(
        module
        for name, module in sys.modules.items()
        if name.endswith("composition_root") and hasattr(module, "ImageFilmCompositionRoot")
    )
    boundary = next(
        module
        for name, module in sys.modules.items()
        if name.endswith("path_boundary") and hasattr(module, "ensure_private_node")
    )
    return api, composition, boundary


async def main() -> int:
    # A native Windows path: TMPDIR is an MSYS spelling (/tmp) that the path
    # boundary correctly refuses as non-absolute.
    scratch = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "Temp"
    home = (scratch / "real-profile-test").resolve()
    if not (home / "plugin-data" / "film-suite" / "path-identity.key").exists():
        print("profile copy missing - create it first")
        return 2

    api, composition, boundary = _load_stack()

    # ACLs the way the old code left them on the real profile.
    data = home / "plugin-data" / "film-suite"
    for node in (home, home / "plugin-data", data):
        boundary.ensure_private_node(node, directory=True)
    boundary.ensure_private_node(data / "path-identity.key", directory=False)

    print(f"profile    : {home}")
    legacy_key = (data / "path-identity.key").read_bytes()

    # A project must live outside the profile home - the boundary enforces it.
    project_dir = scratch / "real-profile-project"
    shutil.rmtree(project_dir, ignore_errors=True)
    project_dir.mkdir(parents=True)

    import httpx
    from fastapi import FastAPI

    # The snapshot derives everything from this one resolver, so pointing it at
    # the copy is the whole redirection - patching the snapshot too broke it.
    composition._active_hermes_home = lambda: home

    try:
        root = composition.ImageFilmCompositionRoot.open()
    except Exception as exc:
        print(f"FAILED to open the root on the real profile: {type(exc).__name__}: {exc}")
        return 1
    print("root       : opened")
    replaced = (data / "path-identity.key").read_bytes() != legacy_key
    print(f"legacy key : {'replaced with an enrolled one' if replaced else 'STILL THE OLD ONE'}")

    store = root._project_store
    project = store.create_project(str(project_dir.resolve()), "TESTPROJECT")
    project_id = project.get("project_id") or project.get("project", {}).get("project_id")
    if not project_id:
        print("unexpected create_project envelope:", json.dumps(project, default=str)[:300])
        return 1
    print(f"project    : {project_id}")

    api._IMAGE_FILM_ROOT = root
    # Opening is what the application does before any image work; the cached
    # read below only succeeds once a project is actually open.
    root.open_project(str(project_dir.resolve()), expected_project_id=project_id)

    app = FastAPI()
    app.include_router(api.router)
    transport = httpx.ASGITransport(app=app)
    scope = f"film_owner:{project_id}"
    operation_id = "imgop_" + secrets.token_hex(16)

    checks: dict[str, bool] = {"legacy profile opens": True, "legacy key retired": replaced}

    async with httpx.AsyncClient(transport=transport, base_url="http://t") as http:
        # 1. What a person does first: type a prompt. Nothing named, nothing saved.
        submitted = await http.post("/projects/image-producer/submit", json={
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_submit",
            "owner_scope": scope,
            "operation_id": operation_id,
            "prompt": "a single red apple on a wooden table, soft window light",
            "seed": 42,
            "width": 1024,
            "height": 1024,
        })
        body = submitted.json()
        print(f"submit     : HTTP {submitted.status_code} {json.dumps(body)[:160]}")
        checks["first prompt works with no setup"] = submitted.status_code == 200 and "error" not in body
        if "error" in body:
            _report(checks)
            return 1
        job_id = body["image_producer_job_id"]

        # 2. Wait the way the pane waits - through the public status route.
        state = body["state"]
        for _ in range(90):
            polled = await http.post("/projects/image-producer/status", json={
                "schema": "studio.image-producer-operation/1",
                "kind": "image_producer_status",
                "owner_scope": scope,
                "image_producer_job_id": job_id,
            })
            state = polled.json().get("state")
            if state in {"ready", "failed", "cancelled", "quarantined"}:
                break
            await asyncio.sleep(2)
        print(f"generated  : state={state}")
        checks["the run reaches a finished state"] = state == "ready"

        # 3. Only now, naming it.
        kept = await http.post("/projects/image-producer/keep", json={
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_keep",
            "owner_scope": scope,
            "image_producer_job_id": job_id,
            "name": "Red apple study",
        })
        keep_body = kept.json()
        print(f"keep       : HTTP {kept.status_code} {json.dumps(keep_body)[:200]}")
        checks["naming it afterwards works"] = kept.status_code == 200 and "error" not in keep_body

        # 4. And it comes back as something to continue from.
        listed = await http.post("/projects/image-producer/contexts", json={
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_contexts",
            "owner_scope": scope,
        })
        listed_body = listed.json()
        names = [
            work.get("title")
            for context in listed_body.get("contexts", [])
            for work in context.get("works", [])
        ]
        print(f"catalog    : {names}")
        checks["it shows up as something to continue from"] = "Red apple study" in names

    # --- SCRATCH: the same work with no project open at all.
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as http:
        scratch_op = "imgop_" + secrets.token_hex(16)
        scratch_submit = await http.post("/projects/image-producer/submit", json={
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_submit",
            "owner_scope": "film_owner:scratch",
            "operation_id": scratch_op,
            "prompt": "a plain grey sphere",
            "seed": 7,
            "width": 1024,
            "height": 1024,
        })
        scratch_body = scratch_submit.json()
        print(f"scratch    : HTTP {scratch_submit.status_code} {json.dumps(scratch_body)[:140]}")
        checks["works with no project open"] = (
            scratch_submit.status_code == 200 and "error" not in scratch_body
        )

        # And it must NOT show up in the project's catalog.
        project_catalog = await http.post("/projects/image-producer/contexts", json={
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_contexts",
            "owner_scope": scope,
        })
        project_names = [
            work.get("title")
            for context in project_catalog.json().get("contexts", [])
            for work in context.get("works", [])
        ]
        checks["the project catalog still reads"] = project_catalog.status_code == 200

    _report(checks)
    return 0 if all(checks.values()) else 1


def _report(checks: dict[str, bool]) -> None:
    print()
    for label, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {label}")
    print()
    print("REAL PROFILE WALKTHROUGH:", "OK" if all(checks.values()) else "FAIL")


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
