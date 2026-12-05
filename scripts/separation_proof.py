"""Separation proof on a COPY of the real profile, through the routes.

Answers the user-level question directly: after this change, does scratch keep
the images made so far, and does a project see none of them?

Uses a copy of the real profile (never the real one) and a real project opened
the way the app opens it.  No ComfyUI call: separation is decided before any
submit reaches the provider.
"""
import asyncio, os, secrets, shutil, sys, tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
REAL = Path(os.environ.get("HERMES_HOME") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes")
sys.path.insert(0, str(REPO))
from tests.backend.helpers import add_hermes_agent_to_sys_path, load_repository_plugin_api  # noqa: E402


def copy_profile(target: Path) -> None:
    for rel in ("film-suite", "plugin-data/film-suite"):
        src = REAL / rel
        if src.exists():
            shutil.copytree(src, target / rel, ignore=shutil.ignore_patterns("backups", "*.log"))
    for name in ("config.yaml", ".env"):
        if (REAL / name).exists():
            shutil.copy2(REAL / name, target / name)


async def main() -> int:
    work = Path(tempfile.mkdtemp(prefix="separation-", dir=os.environ.get("LOCALAPPDATA", "") + "/Temp"))
    home = work / "hermes"; home.mkdir()
    copy_profile(home)
    before = sorted(p.name for p in (home / "film-suite" / "image-contexts").iterdir())
    add_hermes_agent_to_sys_path()
    if os.environ.get("SEPARATION_BACKEND") == "installed":
        import importlib.util
        installed = REAL / "plugins" / "film-suite" / "dashboard" / "plugin_api.py"
        spec = importlib.util.spec_from_file_location("film_suite_installed_separation", installed)
        api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = api
        spec.loader.exec_module(api)
    else:
        api = load_repository_plugin_api()
    print("backend          :", Path(api.__file__).resolve())
    composition = next(m for n, m in sys.modules.items()
                       if n.endswith("composition_root") and hasattr(m, "ImageFilmCompositionRoot"))
    boundary = next(m for n, m in sys.modules.items()
                    if n.endswith("path_boundary") and hasattr(m, "ensure_private_node"))
    composition._active_hermes_home = lambda: home
    api._active_hermes_home = lambda: home
    if os.environ.get("SEPARATION_DEBUG"):
        original = composition._map_exception
        def loud(exc, **kw):
            import traceback; traceback.print_exception(exc)
            return original(exc, **kw)
        composition._map_exception = loud
    data = home / "plugin-data" / "film-suite"
    # The copy must carry the same private ACLs the real profile has.
    for node in (home, home / "plugin-data"):
        boundary.ensure_private_node(node, directory=True)
    for top in (data, home / "film-suite"):
        boundary.ensure_private_node(top, directory=True)
        for node in sorted(top.rglob("*")):
            boundary.ensure_private_node(node, directory=node.is_dir())

    import httpx
    from fastapi import FastAPI
    app = FastAPI(); app.include_router(api.router)
    checks: dict[str, bool] = {}
    base = {"schema": "studio.image-producer-operation/1"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=60) as http:
        async def contexts(scope):
            r = (await http.post("/projects/image-producer/contexts",
                                 json={**base, "kind": "image_producer_contexts", "owner_scope": scope})).json()
            if "error" in r:
                print("  contexts error:", scope, r)
                return None
            return {c["context_id"] for c in r["contexts"]}

        scratch = await contexts("film_owner:scratch")
        print("scratch sees     :", sorted(scratch or []))
        checks["scratch keeps everything made so far"] = scratch == set(before)

        root = api._image_film_root()
        project_dir = work / "project"; project_dir.mkdir()
        from importlib import import_module
        studio = sys.modules[type(root._project_store).__module__.rsplit(".", 1)[0]]
        store = root._project_store
        store.create_project(project_dir, "Separation")
        project_id = store.read_project(project_dir)["project_id"]
        root.open_project(project_dir, expected_project_id=project_id)
        scope = "film_owner:" + project_id

        seen = await contexts(scope)
        print("new project sees :", sorted(seen or []))
        checks["a project sees none of scratch's images"] = seen == set()

        # its own working context, made the way submit makes it
        own = root.read_cached_project_operations(project_id).image_states().ensure_working_context(
            "imgop_" + secrets.token_hex(16))["context_id"]
        checks["the project's work lands in its own place"] = own not in (scratch or set())
        checks["the project sees its own work"] = (await contexts(scope)) == {own}
        checks["scratch does not see the project's work"] = (await contexts("film_owner:scratch")) == set(before)

    print()
    for k, ok in checks.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {k}")
    ok = all(checks.values())
    print("\nSEPARATION PROOF:", "OK" if ok else "FAILED")
    shutil.rmtree(work, ignore_errors=True)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
