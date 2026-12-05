"""The page's call of a script route (lane w15-scr, SCR-072): the same route an agent tool maps to, but without the
agent caller marker, exactly as the Script page posts it. Since SCR-072 an agent tool call is always Hermes'
revision, so a test that needs the artist's hand calls the route this way instead of through the tool.
"""
from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx
from fastapi import FastAPI

from tests.backend.test_agent_route_tools import load_tools


def page_call(api: Any, name: str, args: dict[str, Any]) -> dict[str, Any]:
    """Run tool ``name``'s route as the page does; the answer has the agent tool's shape (ok, http_status, data)."""
    method, path = next((m, p) for n, m, p, _d in load_tools().ROUTE_TOOLS if n == name)
    app = FastAPI()
    app.include_router(api.router)

    async def go() -> httpx.Response:
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1", trust_env=False) as client:
            return await client.request(method, path, params=args if method == "GET" else None,
                                        json=args if method != "GET" else None)

    response = asyncio.run(go())
    data = response.json()
    failed = isinstance(data, dict) and bool(data.get("error") or data.get("ok") is False)
    return json.loads(json.dumps({"ok": bool(response.is_success and not failed), "http_status": response.status_code, "data": data}))
