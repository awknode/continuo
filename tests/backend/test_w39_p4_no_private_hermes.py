"""Lane w39-p4-be (catalog review blocking points 1 and 2): no private Hermes name in the shipped plugin.

Hermes authenticates every ``/api/plugins/<id>/`` request before the plugin's router runs (host
``web_server.auth_middleware`` / ``dashboard_auth.middleware.gated_auth_middleware``; documented in "Extending the
Dashboard": "unauthenticated requests get a 401 before the plugin route runs").  So ``caller_scope`` no longer asks
Hermes' private session verifier; it decides only WHO the already-authenticated caller is: the hosted user (a verified
``Session`` from the public ``hermes_cli.dashboard_auth`` package), the Desktop person (an HTTP request Hermes routed to
the plugin's mount, from loopback, in a Desktop backend), or Hermes' own tool call (in-process, marked; it can only reuse
a scope the person established).
"""
from __future__ import annotations

import ast
import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest
from fastapi import Request  # module level: the route annotation below must resolve under postponed annotations

from tests.backend.test_image_caller_scope import _desktop_request, _load_module, _request, _session

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "backend" / "film-suite"
CALLER_SCOPE = PACKAGE / "dashboard" / "studio_core" / "image_core" / "caller_scope.py"
PRIVATE_TEXT = ("_has_valid_session_token", "hermes_cli.web_server", "from hermes_cli import web_server",
                "dashboard_auth.base", "bound_host", "_SESSION_TOKEN", "app.state", "auth_required")


def _shipped_sources() -> list[Path]:
    # What scripts/build-catalog.py ships of the backend: never tests/ or dashboard/generation/paid/.
    out = []
    for path in sorted(PACKAGE.rglob("*.py")):
        rel = path.relative_to(PACKAGE).as_posix()
        if "__pycache__" in path.parts or rel.startswith(("tests/", "dashboard/generation/paid/")):
            continue
        out.append(path)
    return out


def test_caller_scope_names_no_private_hermes_internal():
    text = CALLER_SCOPE.read_text(encoding="utf-8")
    assert [word for word in PRIVATE_TEXT if word in text] == []
    hermes_imports = []
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("hermes"):
            hermes_imports.append((node.module, tuple(alias.name for alias in node.names)))
        if isinstance(node, ast.Import):
            hermes_imports += [(alias.name, ()) for alias in node.names if alias.name.startswith("hermes")]
    assert hermes_imports == [("hermes_cli.dashboard_auth", ("Session",))]


def test_no_shipped_file_reads_the_private_verifier_or_the_auth_base_module():
    offenders = []
    for path in _shipped_sources():
        text = path.read_text(encoding="utf-8")
        for word in ("_has_valid_session_token", "hermes_cli.web_server", "from hermes_cli import web_server",
                     "dashboard_auth.base", "_SESSION_TOKEN"):
            if word in text:
                offenders.append(f"{path.relative_to(PACKAGE).as_posix()}: {word}")
    assert offenders == []


def test_session_is_exported_by_the_public_package():
    from tests.backend.helpers import add_hermes_agent_to_sys_path
    add_hermes_agent_to_sys_path()
    import hermes_cli.dashboard_auth as public
    assert "Session" in public.__all__


def test_desktop_request_routed_by_hermes_gets_the_desktop_scope_without_any_hermes_verifier(monkeypatch):
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    # Not even importable: the plugin must not need it.
    with mock.patch.dict(sys.modules, {"hermes_cli.web_server": None}):
        scope = module.resolve_trusted_image_film_caller_scope(_desktop_request())
    assert scope.principal_kind == "hermes_desktop_loopback_principal"
    assert scope.principal_id == "desktop"
    assert scope == module.resolve_trusted_image_film_caller_scope(_desktop_request(host="localhost:9119"))
    assert scope == module.resolve_trusted_image_film_caller_scope(_desktop_request(client="::1", host="[::1]:9119"))


@pytest.mark.parametrize("change", [
    {"client": "203.0.113.7"},                                   # a remote socket peer
    {"client": None},                                            # no peer at all
    {"host": "studio.example.com"},                              # a public host name (gated deployment)
    {"host": "127.0.0.1.evil.example"},
    {"host": ""},
    {"path": "/projects/image-producer/session"},                # an in-process app: Hermes' gate never ran
    {"path": "/api/plugins/other-plugin/projects/image-producer/session"},
    {"path": "/api/plugins/film-suite-x/projects/image-producer/session"},
])
def test_only_a_loopback_request_on_the_plugin_mount_is_the_desktop_person(monkeypatch, change):
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    with pytest.raises(module.ImageFilmCallerScopeError) as refused:
        module.resolve_trusted_image_film_caller_scope(_desktop_request(**change))
    assert refused.value.code == "caller_identity_unavailable"
    assert module._DESKTOP_SCOPE_NONCE is None


def test_a_tool_call_cannot_establish_the_desktop_scope_even_shaped_like_the_person(monkeypatch):
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    with module.trusted_agent_call():
        with pytest.raises(module.ImageFilmCallerScopeError):
            module.resolve_trusted_image_film_caller_scope(_desktop_request())
        with pytest.raises(module.ImageFilmCallerScopeError):
            module._desktop_loopback_request_is_authenticated(_desktop_request())
    assert module._DESKTOP_SCOPE_NONCE is None


def test_service_token_principal_on_the_mount_is_still_refused(monkeypatch):
    from tests.backend.helpers import add_hermes_agent_to_sys_path
    add_hermes_agent_to_sys_path()
    from hermes_cli.dashboard_auth import TokenPrincipal
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    request = _desktop_request()
    request.state.token_principal = TokenPrincipal(principal="service", provider="test")
    with pytest.raises(module.ImageFilmCallerScopeError):
        module.resolve_trusted_image_film_caller_scope(request)
    assert module._DESKTOP_SCOPE_NONCE is None


def test_hosted_session_still_wins_and_needs_the_public_session_type(monkeypatch):
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    hosted = module.resolve_trusted_image_film_caller_scope(_request(_session()))
    assert hosted.principal_kind == "host_session_principal" and hosted.user_id == "user-1"


def test_session_route_through_a_real_mount_establishes_and_an_unmounted_app_does_not(monkeypatch):
    import httpx
    from fastapi import APIRouter, FastAPI
    from fastapi.responses import JSONResponse
    module = _load_module()
    monkeypatch.setenv("HERMES_DESKTOP", "1")
    router = APIRouter()

    @router.post("/projects/image-producer/session")
    async def session(request: Request):
        try:
            module._read_request_auth_state(request)
            module._desktop_loopback_request_is_authenticated(request)
            return {"ok": True}
        except module.ImageFilmCallerScopeError as exc:
            return JSONResponse({"error": exc.code}, status_code=401)

    mounted, bare = FastAPI(), FastAPI()
    mounted.include_router(router, prefix="/api/plugins/film-suite")   # how Hermes mounts plugin_api.router
    bare.include_router(router)                                          # how the agent tools dispatch in-process

    async def post(app, path):
        transport = httpx.ASGITransport(app=app, client=("127.0.0.1", 50000))
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:9119") as client:
            return await client.post(path)

    assert asyncio.run(post(bare, "/projects/image-producer/session")).status_code == 401
    assert module._DESKTOP_SCOPE_NONCE is None
    assert asyncio.run(post(mounted, "/api/plugins/film-suite/projects/image-producer/session")).json() == {"ok": True}
    assert module._DESKTOP_SCOPE_NONCE is not None


# --- disclosure follows the code ----------------------------------------------------------------------------------------

def test_disclosure_lists_no_private_hermes_name_and_the_readme_says_so():
    import json
    data = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))
    assert data["hermes_internals"] == []
    template = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    section = template[template.index("### Private Hermes access"):]
    section = section[: section.index("\n## ")]
    assert "Continuo uses no private Hermes interface." in section
    for stale in ("_has_valid_session_token", "session check", "verifier", "{{INTERNALS}}", "internals by name"):
        assert stale not in section, stale


def test_the_build_refuses_a_private_name_the_readme_cannot_list(tmp_path):
    import importlib.util
    import json
    spec = importlib.util.spec_from_file_location("w39_p4_build_catalog", ROOT / "scripts" / "build-catalog.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    data = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))
    data["hermes_internals"] = ["hermes_cli.example._private (x.py)"]
    planted = tmp_path / "catalog-disclosures.json"
    planted.write_text(json.dumps(data), encoding="utf-8")
    with mock.patch.object(build, "DISCLOSURES", planted), pytest.raises(SystemExit, match="hermes_internals"):
        build.write_readme(tmp_path, ["t"])
