"""Shot chain plan + shoot (lane w9-chain item 3) through the agent tools.

plan answers the exact submit body continuo_video_submit would send (hand-written below), the support answer and
inputs_sha256; shoot = plan + support + /submit + the take recorded, in one action. The submit is a fake standing
in for the /submit route (the real one needs the engine); the identity rule (one take per client_request_id) is
proven with a fake ledger row.
"""
from __future__ import annotations

from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.test_chain_document import REF, STEP_ARGS, env, grey_clip  # noqa: F401 - env is the fixture


def chain_with_two_marks(env, frames=130):
    guide = grey_clip(env.approved / "long.mp4", frames)
    out = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, by="hermes", request_id="plan-create-001",
                   ops=[{"op": "create", "label": "Courtyard"},
                        {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)]},
                        {"op": "add_mark", "frame": 0, "label": "Start"}, {"op": "add_mark", "frame": 72, "label": "Gate"},
                        {"op": "set_step", "target_id": REF, "args": STEP_ARGS}])
    return out["chain"], guide


def test_plan_answers_the_exact_submit_body(env):
    chain, guide = chain_with_two_marks(env)
    start, gate = chain["marks"]
    plan = env.call("continuo_chain_plan", chain_id=chain["chain_id"])
    expected = {
        "schema": "studio.generation-request/1", "provider_id": "comfyui-local", "target_id": REF,
        "client_request_id": f"chain-{chain['chain_id']}-r1",
        "args": {"prompt": "A quiet stone courtyard at dusk", "duration_seconds": 5, "seed": 7, "aspect_ratio": "16:9 (Widescreen)",
                 "megapixels": 0.5, "steps": 12, "sampler_name": "er_sde", "scheduler": "beta",
                 "keyframes": [{"source": start["picture"]["path"], "frame": 0}, {"source": gate["picture"]["path"], "frame": 72}],
                 "control_video": str(guide)},
        "save_to": str(env.approved.parent / "project" / "output"), "requested_basename": plan["submit_args"]["requested_basename"],
        # VID-217: the project's own output/ (the take's folder) is one of the chain's roots, as /submit admits it.
        "approved_roots": [str(env.approved), str(env.approved.parent / "project" / "output")],
        "project_id": env.pid, "project_ref": {"project_id": env.pid},
    }
    assert plan["submit_args"] == expected
    # lane p6-name (Project decision 10): the take is named by the project rule (before: "<chain_id>.mp4"); Plan reserves nothing.
    assert __import__("re").fullmatch(r"Chain_video_free_1_\d{8}-\d{6}\.mp4", plan["submit_args"]["requested_basename"]), plan["submit_args"]
    # Plan reserves nothing: a second plan names the SAME take 1 (the counter did not move). Its date-time is the clock
    # of that call (owner run 147: comparing the whole name failed when two calls straddled a second boundary).
    again = env.call("continuo_chain_plan", chain_id=chain["chain_id"])["submit_args"]["requested_basename"]
    assert __import__("re").fullmatch(r"Chain_video_free_1_\d{8}-\d{6}\.mp4", again), again
    assert plan["support"]["supported"] is True and plan["support"]["reasons"] == []
    assert plan["support"]["effective"]["keyframes"] == [{"requested": {"frame": 0}, "resolved_frame": 0}, {"requested": {"frame": 72}, "resolved_frame": 72}]
    assert plan["support"]["effective"]["motion_guide"] == {"frames_in": 130, "fps_in": 24.0, "frames_used": 124, "action": "cut", "offset_frame": 0}
    doc = env.api.studio_core.ProjectStore._chain_module("document")
    assert plan["inputs_sha256"] == doc.inputs_sha256(chain, 24) and len(plan["inputs_sha256"]) == 64
    # the submit body is exactly what the /submit route's own validation accepts for this target
    env.api._h3c_module.validate_args(REF, plan["submit_args"]["args"])


def test_a_guide_at_another_rate_maps_marks_to_shot_frames(env):
    guide = grey_clip(env.approved / "g30.mp4", 180, fps=30)
    out = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, ops=[
        {"op": "create", "label": "Thirty"}, {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)]},
        {"op": "add_mark", "frame": 90, "label": "Mid"}, {"op": "set_step", "target_id": REF, "args": STEP_ARGS}])
    plan = env.call("continuo_chain_plan", chain_id=out["chain"]["chain_id"])
    assert plan["submit_args"]["args"]["keyframes"][0]["frame"] == 72, "guide frame 90 at 30 fps is shot frame 72 at 24 fps"
    assert plan["support"]["effective"]["motion_guide"]["action"] == "resample"


def test_shoot_submits_once_and_records_exactly_one_take(env):
    chain, _guide = chain_with_two_marks(env)
    plan = env.call("continuo_chain_plan", chain_id=chain["chain_id"])
    sent = []
    ledger = {}

    async def fake_submit(body):
        sent.append(body)
        ledger[body["client_request_id"]] = SimpleNamespace(studio_job_id="studio:chain-take-0001")
        return {"result": None, "details": {"id": "studio:chain-take-0001", "status": "queued"}, "reason_code": None}

    with mock.patch.object(env.api, "_chain_submit", side_effect=fake_submit), \
            mock.patch.object(env.api, "_read_client_row", side_effect=lambda cid: ledger.get(cid)):
        shot = env.call("continuo_chain_shoot", chain_id=chain["chain_id"], expected_revision=1, client_request_id="chain-shoot-0001")
        again = env.call("continuo_chain_shoot", chain_id=chain["chain_id"], expected_revision=1, client_request_id="chain-shoot-0001")
    assert len(sent) == 1, "one submit per client_request_id"
    # The submit is the plan's body; the rule name is made at submit time, so only its date-time may differ from
    # the plan's (owner run 147: the same second-boundary straddle as above). Same take number, same everything else.
    rule = __import__("re").compile(r"Chain_video_free_(\d+)_\d{8}-\d{6}\.mp4")
    name_sent, name_plan = sent[0]["requested_basename"], plan["submit_args"]["requested_basename"]
    assert rule.fullmatch(name_sent).group(1) == rule.fullmatch(name_plan).group(1) == "1", (name_sent, name_plan)
    assert {**sent[0], "requested_basename": None} == {**plan["submit_args"], "client_request_id": "chain-shoot-0001", "requested_basename": None}
    assert shot == {"revision": 2, "studio_job_id": "studio:chain-take-0001", "inputs_sha256": plan["inputs_sha256"]}
    assert again["replayed"] is True and again["studio_job_id"] == shot["studio_job_id"]
    read = env.call("continuo_chain_read", chain_id=chain["chain_id"])
    assert [(t["studio_job_id"], t["inputs_sha256"], t["camera"]) for t in read["takes"]] == [("studio:chain-take-0001", plan["inputs_sha256"], None)]
    assert read["status"]["stale"] == [] and read["status"]["ready"] is True


def test_shoot_refuses_with_the_support_reasons_and_submits_nothing(env):
    chain, _guide = chain_with_two_marks(env, frames=100)  # 100 guide frames, the 5 s shot needs 124
    sent = []

    async def fake_submit(body):
        sent.append(body)
        return {"details": {"id": "studio:never"}}

    with mock.patch.object(env.api, "_chain_submit", side_effect=fake_submit), \
            mock.patch.object(env.api, "_read_client_row", return_value=None):
        plan = env.call("continuo_chain_plan", chain_id=chain["chain_id"])
        out = env.refused("continuo_chain_shoot", chain_id=chain["chain_id"], expected_revision=1, client_request_id="chain-shoot-0002")
        stale = env.refused("continuo_chain_shoot", chain_id=chain["chain_id"], expected_revision=9, client_request_id="chain-shoot-0003")
    assert plan["support"]["supported"] is False
    assert out["code"] == "not_supported" and out["reasons"] == plan["support"]["reasons"]
    assert any("100 frames" in r for r in out["reasons"])
    assert stale["code"] == "chain_conflict"
    assert sent == []
    read = env.call("continuo_chain_read", chain_id=chain["chain_id"])
    assert read["takes"] == [] and read["status"]["ready"] is False and read["status"]["reasons"] == plan["support"]["reasons"]


def test_plan_without_a_step_names_what_is_missing(env):
    guide = grey_clip(env.approved / "short.mp4", 30)
    out = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, ops=[
        {"op": "create", "label": "Bare"}, {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)]}])
    plan = env.call("continuo_chain_plan", chain_id=out["chain"]["chain_id"])
    assert plan["submit_args"] is None and plan["support"]["supported"] is False
    assert plan["support"]["reasons"] == ["The shot has no marks.", "No video step is set."]
