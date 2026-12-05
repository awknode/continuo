"""Lane w19-g7hermes item 3 (HER-072): a Hermes tool reports ok only when nothing failed.

Reference: _handle_suite_action (ok only from the page's own acknowledgement). The route tools
(agent_tools.handlers_for) decide ok from the route's answer; each answer shape a route really sends
on failure is one case here, through the same handler Hermes calls, on a fake router:
* a job read with "ok": true and "status": "error" (music analyse / audio stems / song map status),
* a job read with top-level "state": "failed" (control layers, timeline export),
* a failure under "details" next to a top-level state that looks fine,
* a nested job {"job": {"state": "failed"}},
* "status"/"state" "moderated" / "quarantined".
The finished and running answers stay ok (a running job is not a failure; pending is reported by the job itself).
"""
from __future__ import annotations

import asyncio
import json
import types

import pytest
from fastapi import APIRouter

from tests.backend.test_agent_route_tools import load_tools

FAILED = {
    "analyse_error": {"ok": True, "job_id": "a", "status": "error", "error": {"code": "engine_failed"}},
    "control_failed": {"schema": "studio.control-job/1", "state": "failed", "problems": ["no person"]},
    "details_failed": {"state": "ready", "details": {"status": "failed"}},
    "nested_job_failed": {"job": {"state": "failed", "error": {"code": "x"}}},
    "moderated": {"status": "moderated"},
    "quarantined": {"state": "quarantined"},
}
FINE = {
    "analyse_done": {"ok": True, "job_id": "a", "status": "done", "analysis": {}},
    "running": {"ok": True, "status": "running", "progress": 0.4},
    "export_done": {"schema": "studio.timeline-export-job/1", "state": "done"},
    "nested_job_published": {"job": {"state": "published"}},
}


def _handler(answer):
    tools = load_tools()
    router = APIRouter()

    @router.post("/projects/script/read")
    async def read(body: dict):  # noqa: ARG001 - any body
        return answer

    api = types.SimpleNamespace(router=router)
    return tools.handlers_for(api)["continuo_script_read"]


@pytest.mark.parametrize("case", sorted(FAILED))
def test_failed_answers_are_never_ok(case):
    out = json.loads(asyncio.run(_handler(FAILED[case])({})))
    assert out["ok"] is False, (case, out)
    assert out["data"] == FAILED[case]


@pytest.mark.parametrize("case", sorted(FINE))
def test_finished_and_running_answers_stay_ok(case):
    out = json.loads(asyncio.run(_handler(FINE[case])({})))
    assert out["ok"] is True, (case, out)
