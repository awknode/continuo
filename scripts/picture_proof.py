"""Picture proof: a real ComfyUI run, through the routes, on a COPY of the real profile.

Prompt -> status -> the picture the pane would show.  Same reproduction as
before (red apple, seed 42, 1024^2).  PICTURE_BACKEND=installed loads the
installed plugin instead of the checkout - install gaps only show there.

Refuses to submit unless ComfyUI's queue is empty (the user works in it too).
Writes the received picture to the Hermes scratch dir so a human can look.
"""
import asyncio, base64, hashlib, json, os, secrets, shutil, sys, tempfile, time, urllib.request, zlib, struct
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
REAL = Path(os.environ.get("HERMES_HOME") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes")
OUT = REAL / "cache" / "scratch" / "picture-proof.png"
sys.path.insert(0, str(REPO))
from tests.backend.helpers import add_hermes_agent_to_sys_path, load_repository_plugin_api  # noqa: E402
from scripts.separation_proof import copy_profile  # noqa: E402


def comfy_idle() -> bool:
    try:
        with urllib.request.urlopen("http://127.0.0.1:8188/queue", timeout=5) as r:
            q = json.load(r)
    except OSError:
        print("ComfyUI is not reachable on 127.0.0.1:8188 - not submitting.")
        return False
    return not q.get("queue_running") and not q.get("queue_pending")


def png_size(data: bytes) -> tuple[int, int]:
    assert data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR"
    return struct.unpack(">II", data[16:24])


async def main() -> int:
    if not comfy_idle():
        print("ComfyUI is busy - not submitting.")
        return 2
    work = Path(tempfile.mkdtemp(prefix="picture-", dir=os.environ.get("LOCALAPPDATA", "") + "/Temp"))
    home = work / "hermes"; home.mkdir()
    copy_profile(home)
    add_hermes_agent_to_sys_path()
    if os.environ.get("PICTURE_BACKEND") == "installed":
        import importlib.util
        spec = importlib.util.spec_from_file_location(
            "film_suite_installed_picture", REAL / "plugins" / "film-suite" / "dashboard" / "plugin_api.py")
        api = importlib.util.module_from_spec(spec); sys.modules[spec.name] = api; spec.loader.exec_module(api)
    else:
        api = load_repository_plugin_api()
    print("backend    :", Path(api.__file__).resolve())
    composition = next(m for n, m in sys.modules.items()
                       if n.endswith("composition_root") and hasattr(m, "ImageFilmCompositionRoot"))
    boundary = next(m for n, m in sys.modules.items()
                    if n.endswith("path_boundary") and hasattr(m, "ensure_private_node"))
    composition._active_hermes_home = lambda: home
    api._active_hermes_home = lambda: home
    for node in (home, home / "plugin-data"):
        boundary.ensure_private_node(node, directory=True)
    for top in (home / "plugin-data" / "film-suite", home / "film-suite"):
        boundary.ensure_private_node(top, directory=True)
        for node in sorted(top.rglob("*")):
            boundary.ensure_private_node(node, directory=node.is_dir())

    import httpx
    from fastapi import FastAPI
    app = FastAPI(); app.include_router(api.router)
    base = {"schema": "studio.image-producer-operation/1", "owner_scope": "film_owner:scratch"}
    checks: dict[str, bool] = {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=120) as http:
        body = (await http.post("/projects/image-producer/submit", json={
            **base, "kind": "image_producer_submit", "operation_id": "imgop_" + secrets.token_hex(16),
            "prompt": "a single red apple on a wooden table, soft window light, photographic",
            "seed": 42, "width": 1024, "height": 1024})).json()
        print("submit     :", {k: body.get(k) for k in ("state", "image_producer_job_id", "error")})
        checks["generate starts"] = "error" not in body
        job_id = body.get("image_producer_job_id")
        status: dict = {}
        started = time.monotonic()
        while job_id and time.monotonic() - started < 240:
            status = (await http.post("/projects/image-producer/status", json={
                **base, "kind": "image_producer_status", "image_producer_job_id": job_id})).json()
            if status.get("picture") == "available" or status.get("state") in {"failed", "cancelled", "quarantined"}:
                break
            await asyncio.sleep(1.5)
        print("status     :", {k: status.get(k) for k in ("state", "picture", "failure_reason", "quarantine_reason")},
              f"after {time.monotonic() - started:.1f}s")
        checks["the run finishes and its picture comes home"] = status.get("picture") == "available"
        pic = (await http.post("/projects/image-producer/picture", json={
            **base, "kind": "image_producer_picture", "image_producer_job_id": job_id})).json() if job_id else {}
        data = base64.b64decode(pic.get("data_base64", "")) if "data_base64" in pic else b""
        print("picture    :", {k: pic.get(k) for k in ("mime_type", "width", "height", "error")}, len(data), "bytes")
        checks["the pane receives a real PNG of the right size"] = bool(data) and png_size(data) == (1024, 1024)
        checks["the bytes match what the plugin published"] = bool(data) and hashlib.sha256(data).hexdigest() == pic.get("sha256")
        other = await http.post("/projects/image-producer/picture", json={
            **base, "owner_scope": "film_owner:prj_" + "0" * 32, "kind": "image_producer_picture",
            "image_producer_job_id": job_id})
        checks["another scope cannot read it"] = "data_base64" not in other.text
        again = (await http.post("/projects/image-producer/picture", json={
            **base, "kind": "image_producer_picture", "image_producer_job_id": job_id})).json()
        checks["reading it again gives the same picture"] = again.get("sha256") == pic.get("sha256")
        # Keep: the picture, its prompt and seed are bound to a named revision
        kept = (await http.post("/projects/image-producer/keep", json={
            **base, "kind": "image_producer_keep", "image_producer_job_id": job_id,
            "name": "Picture proof apple"})).json() if job_id else {}
        print("keep       :", {k: kept.get(k) for k in ("name", "revision_id", "error")})
        listing = (await http.post("/projects/image-producer/contexts", json={
            **base, "kind": "image_producer_contexts"})).json()
        rows = [
            {"title": work["title"], **revision}
            for context in listing.get("contexts", [])
            for work in context["works"]
            for revision in work["saved_revisions"]
            if revision["revision_id"] == kept.get("revision_id")
        ]
        row = rows[0] if len(rows) == 1 else {}
        checks["keep binds the picture under its name"] = (
            row.get("title") == "Picture proof apple" and row.get("image_producer_job_id") == job_id)
        checks["the kept revision remembers prompt and seed"] = (
            row.get("seed") == 42 and str(row.get("prompt", "")).startswith("a single red apple"))
        kept_pic = (await http.post("/projects/image-producer/picture", json={
            **base, "kind": "image_producer_picture", "image_producer_job_id": row.get("image_producer_job_id") or job_id})).json()
        checks["the kept picture reads back identical"] = kept_pic.get("sha256") == pic.get("sha256")
        other_keep = await http.post("/projects/image-producer/keep", json={
            **base, "owner_scope": "film_owner:prj_" + "0" * 32, "kind": "image_producer_keep",
            "image_producer_job_id": job_id, "name": "stolen"})
        checks["another scope cannot keep it"] = other_keep.status_code == 404
        if data:
            OUT.write_bytes(data)
            print("saved      :", OUT)

    print()
    for k, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {k}")
    ok = all(checks.values())
    print("\nPICTURE PROOF:", "OK" if ok else "FAILED")
    shutil.rmtree(work, ignore_errors=True)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
