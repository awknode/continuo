"""Exercise the public generation-status route against a real opened project.

Not a unit test: this builds a real ImageFilmCompositionRoot over a real
project directory, runs one real generation through the coordinator, and then
asks the HTTP route about it. It proves the route reads the same ledger the
producer wrote to — the thing no fixture can establish.

  python scripts/route_proof.py [--dry-run]
"""
from __future__ import annotations

import asyncio
import datetime
import hashlib
import importlib
import importlib.util
import json
import os
import secrets
import sys
import tempfile
from pathlib import Path
from types import ModuleType

import httpx
from fastapi import FastAPI

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.backend.helpers import load_repository_plugin_api  # noqa: E402


def _load(name: str, directory: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        name, directory / "__init__.py", submodule_search_locations=[str(directory)])
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


async def main(dry_run: bool) -> int:
    api = load_repository_plugin_api()
    base = Path(tempfile.mkdtemp(prefix="route-proof-"))
    home = base / "hermes-home"
    project_dir = base / "project"
    project_dir.mkdir(parents=True)

    from tests.backend.test_image_film_composition_root import _load_root
    _generation_pkg, studio, composition = _load_root()
    # Same mechanism the composition-root tests use: redirect the module-level
    # home resolver and let the stack create its own key with the private ACL
    # it requires. Do not set HERMES_HOME as well - two resolvers disagreeing
    # is exactly what makes enrollment fail.
    composition._active_hermes_home = lambda: home

    # Order matters and mirrors the tests: the root bootstraps the profile key
    # first; creating a project beforehand writes into the home with a second
    # boundary instance and enrollment then finds a home it did not prepare.
    root = composition.ImageFilmCompositionRoot.open()
    try:
        store = studio.ProjectStore(boundary=studio.PathBoundary(hermes_home=home))
        store.create_project(project_dir, "Route Proof")
        project_id = store.read_project(project_dir)["project_id"]
        print(f"project     : {project_id}")
        bundle = root.open_project(project_dir, expected_project_id=project_id)
        jobs = bundle.producer_jobs
        print(f"job store   : {type(jobs).__name__}")

        # --- put one real job into that very ledger
        # image_proof.py already proves the full producer chain end to end.
        # What is open here is narrower: does the public route read THIS
        # project's ledger?  So use the real contract builder with a real owner
        # claim from the project's own image store - no hand-built envelopes.
        pkg = _generation_pkg.__name__
        contract = importlib.import_module(f"{pkg}.image_contract")
        states = bundle.image_store

        context_id = "imgctx_" + secrets.token_hex(16)
        work_id = "imgwork_" + secrets.token_hex(16)
        revision_id = "imgrev_" + secrets.token_hex(16)
        now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")
        content = {
            "intent": "route proof",
            "intent_sha256": hashlib.sha256(b"route proof").hexdigest(),
            "notes": "route_proof.py",
            "references": [],
            "alternatives": [],
        }
        authority = root._image_owner
        states.publish_initial(
            {
                "schema": "studio.image-state/2",
                "context_id": context_id,
                "revision": 1,
                "updated_at": now,
                "receipt_key_fingerprint": authority.receipt_key_fingerprint,
                "receipt_key_enrollment_id": authority.receipt_key_enrollment_id,
                "state": {
                    "works": [{
                        "work_id": work_id,
                        "name": "Route proof",
                        "draft": {**dict(content), "based_on_revision_id": revision_id, "draft_generation": 1},
                        "saved_revisions": [{
                            "revision_id": revision_id,
                            "work_id": work_id,
                            "parent_revision_id": None,
                            "saved_at": now,
                            "content": dict(content),
                            "selected_artifact": None,
                            "material_ids": [],
                        }],
                    }],
                    "materials": [],
                    "receipts": [],
                    "receipt_floor_at": now,
                },
            },
            "imgop_" + secrets.token_hex(16),
        )
        claim = states.load_current_owner(context_id, work_id, "saved_revision", revision_id)
        basis = {k: claim[k] for k in (
            "context_id", "work_id", "basis_kind", "revision_id", "draft_generation", "basis_content_sha256")}
        policy = {
            "mode": "specified", "owner_token": claim["owner_token"],
            "expected_revision": claim["expected_revision"],
            "context_id": context_id, "work_id": work_id, "revision_id": revision_id,
        }
        snapshot = contract.build_snapshot("route proof", 42, 1024, 1024, basis, policy)
        operation_id = "imgop_" + secrets.token_hex(16)

        # --- CATALOG through the public route: does the pane get a usable basis?
        app_catalog = FastAPI()
        app_catalog.include_router(api.router)
        api._IMAGE_FILM_ROOT = root
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app_catalog), base_url="http://test"
        ) as http:
            catalog = await http.post("/projects/image-producer/contexts", json={
                "schema": "studio.image-producer-operation/1",
                "kind": "image_producer_contexts",
                "owner_scope": f"film_owner:{project_id}",
            })
        print(f"catalog     : HTTP {catalog.status_code}")
        catalog_body = catalog.json()
        print(json.dumps(catalog_body, indent=2, sort_keys=True)[:600])
        catalog_text = json.dumps(catalog_body)
        catalog_rows = [
            (c["context_id"], w["work_id"], r["revision_id"])
            for c in catalog_body.get("contexts", [])
            for w in c.get("works", [])
            for r in w.get("saved_revisions", [])
        ]

        # --- SUBMIT through the public route (no ComfyUI needed: a transport
        # failure still produces a real persisted job, which is what we verify)
        app = FastAPI()
        app.include_router(api.router)
        api._IMAGE_FILM_ROOT = root
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
            # The first run names nothing: this is what a user actually does
            # when they open the pane and type a prompt.
            submitted = await http.post("/projects/image-producer/submit", json={
                "schema": "studio.image-producer-operation/1",
                "kind": "image_producer_submit",
                "owner_scope": f"film_owner:{project_id}",
                "operation_id": operation_id,
                "prompt": "route proof",
                "seed": 42,
                "width": 1024,
                "height": 1024,
            })
        print(f"submit      : HTTP {submitted.status_code}")
        submit_body = submitted.json()
        print(json.dumps(submit_body, indent=2, sort_keys=True))
        if "error" in submit_body:
            print("submit route returned an error envelope")
            return 1
        job_id = submit_body["image_producer_job_id"]
        job = jobs.get_job(job_id)
        print(f"context     : {context_id}")
        print(f"job         : {job_id} state={job['state']}")

        # --- now ask the ROUTE, not the store
        payload = {
            "schema": "studio.image-producer-operation/1",
            "kind": "image_producer_status",
            "owner_scope": f"film_owner:{project_id}",
            "image_producer_job_id": job_id,
        }
        # A user names something after it finished, so wait for the run the way
        # the pane does - bounded, and honest about not finishing.
        # Polling the ledger alone never advances a job: the coordinator is what
        # reconciles a provider run into a terminal state, which is exactly what
        # the pane's status poll drives through the public route.
        for _ in range(60):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as http:
                polled = await http.post("/projects/image-producer/status", json=payload)
            current = jobs.get_job(job_id)
            if current["state"] in {"ready", "failed", "cancelled", "quarantined"}:
                break
            await asyncio.sleep(2)
        print(f"run finished : state={current['state']}")
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
            response = await http.post("/projects/image-producer/status", json=payload)
        body = response.json()
        print(f"route       : HTTP {response.status_code}")
        print(json.dumps(body, indent=2, sort_keys=True))


        # --- KEEP: name the result, the way a user does it afterwards
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as http:
            kept = await http.post("/projects/image-producer/keep", json={
                "schema": "studio.image-producer-operation/1",
                "kind": "image_producer_keep",
                "owner_scope": f"film_owner:{project_id}",
                "image_producer_job_id": job_id,
                "name": "Route proof figure",
            })
            print(f"keep        : HTTP {kept.status_code}")
            keep_body = kept.json()
            print(json.dumps(keep_body, indent=2, sort_keys=True)[:400])
            after = await http.post("/projects/image-producer/contexts", json={
                "schema": "studio.image-producer-operation/1",
                "kind": "image_producer_contexts",
                "owner_scope": f"film_owner:{project_id}",
            })
        after_body = after.json()
        kept_names = [
            w.get("title")
            for c in after_body.get("contexts", [])
            for w in c.get("works", [])
        ]

        checks = {
            "catalog http 200": catalog.status_code == 200,
            "catalog offers the real revision": (context_id, work_id, revision_id) in catalog_rows,
            "catalog hides the owner token": "owner_token" not in catalog_text,
            "catalog hides storage": "publication_path" not in catalog_text,
            "submit http 200": submitted.status_code == 200,
            "first run needs no saved revision": submitted.status_code == 200 and "error" not in submit_body,
            "submit persisted a real job": isinstance(job, dict) and job["image_producer_job_id"] == job_id,
            "submit hid storage": "publication_path" not in json.dumps(submit_body),
            "http 200": response.status_code == 200,
            "same job id": body.get("image_producer_job_id") == job_id,
            "state from ledger": body.get("state") in {job["state"], current["state"]},
            "no publication path": "publication_path" not in json.dumps(body),
            "no local path leak": str(base) not in json.dumps(body),
            "keep http 200": kept.status_code == 200 and "error" not in keep_body,
            "keep named the work": "Route proof figure" in kept_names,
            "keep hid storage": "publication_path" not in json.dumps(keep_body),
        }
        # unknown job must not invent a state
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
            missing = await http.post("/projects/image-producer/status",
                                      json={**payload, "image_producer_job_id": "imgjob_" + "f" * 32})
        checks["unknown job → 404"] = missing.status_code == 404

        print()
        for k, ok in checks.items():
            print(f"  {'OK  ' if ok else 'FAIL'} {k}")
        if all(checks.values()):
            print("\nROUTE PROOF: OK")
            return 0
        print("\nROUTE PROOF: FAIL")
        return 1
    finally:
        root.close()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main("--dry-run" in sys.argv)))
