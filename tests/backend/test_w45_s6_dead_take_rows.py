"""Lane w45-s6 item 3 (release run finding P2): a take row left running by a dead process never blocks a later take.

A music or voice take's ledger row (connection local-music / local-voice) is the one active row the ledger allows per
connection; the take queue that owned it lives in the Hermes process that queued it. On the base, after a kill or a
restart during a take, the row stayed running and every later take of that kind refused provider_busy (music) or
never started (voice). Now the owner of each row is recorded before the row exists (pid + process start, beside the
ledger), and before a new take is admitted (and when the takes are listed) every active row of the connection whose
owner is gone is closed failed job_lost; the take reads failed take_interrupted. A row of a live owner (this process,
or another Hermes on the same home) is left alone.

The dead process is simulated faithfully: a row made through the real JobStore exactly as a take makes it, owned by a
token of a process that has exited (a real child process that ran and ended), plus the take entry the dead process had
written into the project's take state.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import uuid

import pytest

from tests.backend.test_voice_routes import _cast, api  # noqa: F401 - shared fixture
from tests.backend.test_voice_routes import env as voice_env  # noqa: F401
from tests.backend.test_w16_mus_routes import env as music_env  # noqa: F401


def _dead_token(api) -> str:  # noqa: F811
    """The owner token of a real process that ran and has ended."""
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait(60)
    return f"{child.pid}:12345"


def _live_foreign_token(api):  # noqa: F811
    """Another running process (another Hermes on the same home); start 0 = its start time was not recorded."""
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    return child, f"{child.pid}:0"


def _write_owner(env, client_request_id: str, token: str) -> None:
    """The owner file as the product records it: <ledger folder>/take-owners/<client_request_id>.json."""
    folder = env.jobs.path.parent / "take-owners"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{client_request_id}.json").write_text(json.dumps({"owner": token, "at": time.time()}), encoding="utf-8")


def _orphan_row(env, connection: str, client_request_id: str, *, token: str | None):
    """The row a take of another process left: made like the take makes it, owned by ``token``."""
    api_ = env.api
    folder = env.tmp / "orphan"
    folder.mkdir(exist_ok=True)
    request = api_.generation.GenerationRequest(
        client_request_id=client_request_id, provider_id="comfyui-local", target_id="orphan-target", args={"prompt": "x", "seed": 1},
        save_to=str(folder / "take.flac"), approved_roots=[str(folder)], project_id=env.ref["project_id"])
    if token is not None:
        _write_owner(env, client_request_id, token)
    record = env.jobs.create_or_get_job(request, connection_id=connection, frozen_destination=str(folder), requested_basename="take.flac")
    env.jobs.transition(record.studio_job_id, "running")
    return record


# --- music ---------------------------------------------------------------------------------------------------

def _music_take_entry(env, record, take_id):
    def add(body):
        body["takes"][take_id] = {"target_id": "sa3-small-music-v1", "values": {"seed": 1}, "stages": ["audio"], "seed": 1, "by": "hermes",
                                  "state": "running", "stage": "audio", "notes": None, "facts": {}, "recipe": None, "error": None, "code": None,
                                  "studio_job_id": record.studio_job_id, "created_at": time.time() - 30, "warnings": [], "expected_seconds": 3.0}
    env.api._music_gen_update(env.ref["project_id"], add)


def test_music_a_row_of_a_dead_process_is_closed_and_the_next_take_runs(music_env):  # noqa: F811
    env = music_env
    take_id = f"mtake_{uuid.uuid4().hex[:12]}"
    record = _orphan_row(env, "local-music", f"music-{take_id}", token=_dead_token(env.api))
    _music_take_entry(env, record, take_id)
    out = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values={"prompt": "Calm guitar", "length": 2, "seed": 4})
    assert out["ok"], out
    env.settle()
    takes = {t["take_id"]: t for t in env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]}
    new = takes[out["data"]["takes"][0]["take_id"]]
    assert new["state"] == "ready", new
    old = takes[take_id]
    assert old["state"] == "failed" and old["code"] == "take_interrupted" and old["error"] == "The take was stopped", old
    row = env.jobs.get_job(record.studio_job_id)
    assert row.state == "failed" and row.reason_code == "job_lost"


def test_music_a_row_of_a_live_process_is_left_alone(music_env):  # noqa: F811
    env = music_env
    child, token = _live_foreign_token(env.api)
    try:
        take_id = f"mtake_{uuid.uuid4().hex[:12]}"
        record = _orphan_row(env, "local-music", f"music-{take_id}", token=token)
        _music_take_entry(env, record, take_id)
        out = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values={"prompt": "Calm guitar", "length": 2, "seed": 4})
        assert out["ok"], out
        env.settle()
        assert env.jobs.get_job(record.studio_job_id).state == "running"  # the other Hermes still makes its take
        takes = {t["take_id"]: t for t in env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]}
        assert takes[take_id]["state"] == "running", takes[take_id]
        new = takes[out["data"]["takes"][0]["take_id"]]
        assert new["state"] == "failed" and new["code"] == "provider_busy", new  # one take at a time across processes
    finally:
        child.kill()
        child.wait(30)


def test_music_listing_alone_shows_the_dead_take_interrupted(music_env):  # noqa: F811
    env = music_env
    take_id = f"mtake_{uuid.uuid4().hex[:12]}"
    record = _orphan_row(env, "local-music", f"music-{take_id}", token=_dead_token(env.api))
    _music_take_entry(env, record, take_id)
    (take,) = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
    assert take["state"] == "failed" and take["code"] == "take_interrupted"
    assert env.jobs.get_job(record.studio_job_id).state == "failed"


# --- voice ---------------------------------------------------------------------------------------------------

def _voice_take_entry(env, record, line_id):
    def register(body):
        body["takes"][record.studio_job_id] = {"line_id": line_id, "selected": False, "gain_db": 0.0,
                                               "facts": {"target_id": "drama3-clone-v1", "seed": 1, "warnings": [], "state": "running"}}
    env.api._voice_store_module.update(env.api._voice_state_dir(), env.ref["project_id"], register)


def test_voice_a_row_of_a_dead_process_is_closed_and_the_next_take_runs(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    record = _orphan_row(env, "local-voice", f"voice-{uuid.uuid4().hex}", token=_dead_token(env.api))
    _voice_take_entry(env, record, line["id"])
    out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1, values={"seed": 30})
    assert out["ok"], out
    env.settle()
    takes = {t["studio_job_id"]: t for t in env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]}
    old = takes.pop(record.studio_job_id)
    assert old["state"] == "failed" and old["code"] == "take_interrupted" and old["error"] == "The take was stopped", old
    assert [t["state"] for t in takes.values()] == ["ready"], takes
    assert env.jobs.get_job(record.studio_job_id).reason_code == "job_lost"


def test_voice_a_row_of_a_live_process_is_left_alone(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    child, token = _live_foreign_token(env.api)
    try:
        record = _orphan_row(env, "local-voice", f"voice-{uuid.uuid4().hex}", token=token)
        _voice_take_entry(env, record, line["id"])
        listed = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
        assert [t["state"] for t in listed] == ["running"], listed
        assert env.jobs.get_job(record.studio_job_id).state == "running"
    finally:
        child.kill()
        child.wait(30)


def test_a_row_without_an_owner_file_from_before_this_boot_is_closed(voice_env):  # noqa: F811
    """A row an earlier version left (no owner file): closed when it was last touched before this machine started."""
    env = voice_env
    record = _orphan_row(env, "local-voice", f"voice-{uuid.uuid4().hex}", token=None)
    module = env.api._take_owner_module()
    owners = env.api._take_owners(env.jobs)
    assert module.settle(env.jobs, "local-voice", owners, boot=record.updated_at - 10) == []  # younger than boot: kept
    closed = module.settle(env.jobs, "local-voice", owners, boot=record.updated_at + 10)
    assert [r.studio_job_id for r in closed] == [record.studio_job_id]
    assert json.loads(json.dumps(env.jobs.get_job(record.studio_job_id).to_dict()))["state"] == "failed"
