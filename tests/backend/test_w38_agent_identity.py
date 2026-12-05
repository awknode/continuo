from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
import asyncio
from pathlib import Path

import pytest
from tests.backend.test_image_caller_scope import _load_module, _desktop_request
from tests.backend.helpers import add_hermes_agent_to_sys_path, repository_root


# Design change w39-p4-be (catalog review point 1, not a weakened check): no Hermes verifier is patched; the person is
# a request on the plugin mount (Hermes authenticated it before the router ran); an in-process tool request is not.
IN_PROCESS = "/projects/image-producer/session"


def setup_scope(monkeypatch):
    module = _load_module()
    monkeypatch.setenv('HERMES_DESKTOP', '1')
    return module


def test_marker_without_verified_desktop_fails(monkeypatch):
    module = setup_scope(monkeypatch)
    with module.trusted_agent_call():
        with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
            module.resolve_trusted_image_film_caller_scope(_desktop_request())


def test_marker_reuses_verified_scope_across_apps(monkeypatch):
    module = setup_scope(monkeypatch)
    expected = module.resolve_trusted_image_film_caller_scope(_desktop_request())
    with module.trusted_agent_call():
        actual = module.resolve_trusted_image_film_caller_scope(_desktop_request())
    assert actual == expected
    assert module.resolve_trusted_image_film_caller_scope(_desktop_request()) == expected


def test_marker_refuses_without_desktop_flag(monkeypatch):
    module = setup_scope(monkeypatch)
    module.resolve_trusted_image_film_caller_scope(_desktop_request())
    monkeypatch.delenv('HERMES_DESKTOP')
    with module.trusted_agent_call():
        with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
            module.resolve_trusted_image_film_caller_scope(_desktop_request())


def test_marker_refuses_a_request_from_another_machine(monkeypatch):
    module = setup_scope(monkeypatch)
    module.resolve_trusted_image_film_caller_scope(_desktop_request())
    with module.trusted_agent_call():
        for request in (_desktop_request(client='203.0.113.7'), _desktop_request(client=None)):
            with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
                module.resolve_trusted_image_film_caller_scope(request)


def test_marker_refuses_gated_request(monkeypatch):
    module = setup_scope(monkeypatch)
    module.resolve_trusted_image_film_caller_scope(_desktop_request())
    with module.trusted_agent_call():
        with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
            module.resolve_trusted_image_film_caller_scope(_desktop_request(host='studio.example.com'))


def test_marker_cannot_establish_the_scope_even_on_the_mount(monkeypatch):
    module = setup_scope(monkeypatch)
    with module.trusted_agent_call():
        with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
            module._desktop_loopback_request_is_authenticated(_desktop_request())
    assert module._DESKTOP_SCOPE_NONCE is None


def test_thread_started_outside_context_cannot_use_marker(monkeypatch):
    module = setup_scope(monkeypatch)
    module.resolve_trusted_image_film_caller_scope(_desktop_request())
    def external():
        with pytest.raises(module.ImageFilmCallerScopeError, match='caller_identity_unavailable'):
            module.resolve_trusted_image_film_caller_scope(_desktop_request(path=IN_PROCESS))
    with ThreadPoolExecutor(max_workers=1) as pool:
        with module.trusted_agent_call():
            pool.submit(external).result()


def test_backend_does_not_borrow_host_token():
    root = repository_root() / 'backend'
    offenders = []
    for path in root.rglob('*.py'):
        text = path.read_text(encoding='utf-8')
        if '_SESSION_TOKEN' in text or 'sys.modules.get("hermes_cli.web_server")' in text:
            offenders.append(str(path))
    assert offenders == []


def test_http_forgery_cannot_create_identity(monkeypatch):
    import httpx
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse
    module = setup_scope(monkeypatch)
    app = FastAPI()  # an app Hermes did not mount: its gate never ran, so nothing on the request may be the person
    @app.post("/scope")
    async def scope(request: Request):
        try:
            return {"scope": module.resolve_trusted_image_film_caller_scope(request).scope_id}
        except module.ImageFilmCallerScopeError as exc:
            return JSONResponse({"error": exc.code}, status_code=401)
    async def exercise():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:9119") as client:
            for kwargs in ({}, {"headers": {"x-trusted-agent-call": "true"}},
                           {"params": {"trusted_agent_call": "true"}},
                           {"json": {"trusted_agent_call": True}},
                           {"cookies": {"trusted_agent_call": "true"}}):
                result = await client.post("/scope", **kwargs)
                assert result.status_code == 401
                assert result.json()["error"] == "caller_identity_unavailable"
    asyncio.run(exercise())


@pytest.mark.parametrize('session_mode', ['verified', 'absent', 'invalid'])
def test_cold_start_session_route_and_agent_submit(monkeypatch, session_mode):
    import httpx
    import json
    import secrets
    from tests.backend.test_image_picture_route import PictureRouteTests, SCHEMA, SCRATCH
    from tests.backend.test_agent_route_tools import load_tools
    from fastapi import FastAPI
    PictureRouteTests.setUpClass()
    fixture = PictureRouteTests(methodName='test_a_finished_run_brings_its_picture_home_and_the_pane_can_show_it')
    fixture.setUp()
    try:
        api = fixture.api
        module = api._image_film_caller_scope_module
        monkeypatch.setattr(module, '_DESKTOP_SCOPE_NONCE', None)
        monkeypatch.setenv('HERMES_DESKTOP', '1')
        # 'verified': the router as Hermes mounts it (its gate ran); 'invalid': the same router in an app Hermes did not mount.
        mounted = FastAPI()
        mounted.include_router(api.router, prefix='/api/plugins/film-suite')
        async def session():
            app, prefix = (mounted, '/api/plugins/film-suite') if session_mode == 'verified' else (fixture.app, '')
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://127.0.0.1:9119') as client:
                return await client.post(prefix + '/projects/image-producer/session')
        if session_mode != 'absent':
            response = asyncio.run(session())
            if session_mode == 'verified':
                assert response.json() == {'ok': True}, response.text
            else:
                assert response.json()['error']['code'] == 'caller_identity_unavailable', response.text
        payload = {'schema': SCHEMA, 'kind': 'image_producer_submit', 'owner_scope': SCRATCH,
                   'operation_id': 'imgop_' + secrets.token_hex(16), 'prompt': 'a red apple',
                   'seed': 42, 'width': 1024, 'height': 1024,
                   'render_spec': api._image_contract_module().default_render_spec(42, 1024, 1024)}
        result = json.loads(asyncio.run(load_tools().handlers_for(api)['continuo_image_submit'](payload)))
        # The image submit is owner-scope bound (not caller-scope bound), as before w38: it must keep working
        # with or without a verified Desktop session; the session route only establishes the Desktop scope.
        assert result['ok'], result
        if session_mode == 'verified':
            assert module._DESKTOP_SCOPE_NONCE is not None
        else:
            assert module._DESKTOP_SCOPE_NONCE is None
    finally:
        fixture.doCleanups()


def test_real_agent_image_submit_poll_and_desktop_interoperability(monkeypatch):
    import json
    import secrets
    from tests.backend.test_image_picture_route import PictureRouteTests, SCHEMA, SCRATCH
    from tests.backend.test_agent_route_tools import load_tools
    from tests.backend.test_image_film_adoption import preview_request
    from fastapi import FastAPI
    PictureRouteTests.setUpClass()
    fixture = PictureRouteTests(methodName="test_a_finished_run_brings_its_picture_home_and_the_pane_can_show_it")
    fixture.setUp()
    try:
        api = fixture.api
        module = api._image_film_caller_scope_module
        monkeypatch.setattr(module, "_DESKTOP_SCOPE_NONCE", None)
        monkeypatch.setenv("HERMES_DESKTOP", "1")
        mounted = FastAPI()
        mounted.include_router(api.router, prefix="/api/plugins/film-suite")
        async def http(path, payload, verified=True):
            import httpx
            # verified: the router as Hermes mounts it (its gate ran); else the same router in an app Hermes did not mount.
            app, prefix = (mounted, "/api/plugins/film-suite") if verified else (fixture.app, "")
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:9119") as client:
                return await client.post(prefix + path, json=payload)
        film = preview_request()
        denied = asyncio.run(http("/projects/film-image/preview", film, False))
        assert denied.json().get("error", {}).get("code") == "caller_identity_unavailable", denied.text
        verified = asyncio.run(http("/projects/film-image/preview", film))
        assert verified.json().get("error", {}).get("code") != "caller_identity_unavailable", verified.text
        tools = load_tools().handlers_for(api)
        agent_film = json.loads(asyncio.run(tools["continuo_film_image_preview"](film)))
        assert "data" in agent_film, agent_film
        assert agent_film["data"].get("error", {}).get("code") == verified.json().get("error", {}).get("code"), agent_film
        assert agent_film["data"].get("error", {}).get("code") != "caller_identity_unavailable", agent_film
        render_spec = api._image_contract_module().default_render_spec(42, 1024, 1024)
        payload = {"schema": SCHEMA, "kind": "image_producer_submit", "owner_scope": SCRATCH,
                   "operation_id": "imgop_" + secrets.token_hex(16), "prompt": "a red apple",
                   "seed": 42, "width": 1024, "height": 1024, "render_spec": render_spec}
        agent_submit = json.loads(asyncio.run(tools["continuo_image_submit"](payload)))
        assert agent_submit["ok"], agent_submit
        agent_job = agent_submit["data"]["image_producer_job_id"]
        status = {"schema": SCHEMA, "kind": "image_producer_status", "owner_scope": SCRATCH, "image_producer_job_id": agent_job}
        desktop_status = asyncio.run(http("/projects/image-producer/status", status))
        assert "error" not in desktop_status.json(), desktop_status.text
        payload["operation_id"] = "imgop_" + secrets.token_hex(16)
        desktop_submit = asyncio.run(http("/projects/image-producer/submit", payload)).json()
        assert "error" not in desktop_submit, desktop_submit
        status["image_producer_job_id"] = desktop_submit["image_producer_job_id"]
        agent_status = json.loads(asyncio.run(tools["continuo_image_poll"](status)))
        assert agent_status["ok"], agent_status
    finally:
        fixture.doCleanups()
