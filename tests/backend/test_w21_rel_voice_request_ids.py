"""Lane w21-rel AUD-145 (review codex2-architecture finding 6): Voice generate takes an optional caller-stable
request_id, like Music generate and /generation submit client_request_id. Same id + same request returns the batch
it made (replayed, nothing queued again); same id + another request refuses request_id_reused; without an id every
call is a new batch (never deduped by line or seed). The receipt is durable before anything is queued.
Engine: the existing FakeEngine of test_voice_routes (no model runs)."""
from __future__ import annotations

from tests.backend.test_voice_routes import _cast, api, env  # noqa: F401 - pytest fixtures


def _generate(env, line, **extra):
    return env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", **extra)


def _listed(env, line):
    return env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]


def test_same_request_id_and_request_returns_the_first_batch(env):
    line, _fisher = _cast(env)
    first = _generate(env, line, count=2, values={"seed": 7}, request_id="w21_rel_voice_01")
    assert first["ok"], first
    again = _generate(env, line, count=2, values={"seed": 7}, request_id="w21_rel_voice_01")
    env.settle()
    assert again["ok"], again
    assert again["data"]["batch"] == first["data"]["batch"] and again["data"]["planned"] == first["data"]["planned"]
    assert again["data"]["replayed"] is True and first["data"]["replayed"] is False
    assert len(_listed(env, line)) == 2, "a retry with the same id queues nothing"


def test_same_request_id_with_another_request_refuses(env):
    line, _fisher = _cast(env)
    assert _generate(env, line, values={"seed": 7}, request_id="w21_rel_voice_02")["ok"]
    other = _generate(env, line, values={"seed": 8}, request_id="w21_rel_voice_02")
    env.settle()
    assert other["ok"] is False and other["data"]["error"]["code"] == "request_id_reused", other
    assert len(_listed(env, line)) == 1


def test_without_a_request_id_every_call_is_a_new_batch(env):
    line, _fisher = _cast(env)
    a = _generate(env, line, values={"seed": 7})
    b = _generate(env, line, values={"seed": 7})
    env.settle()
    assert a["ok"] and b["ok"] and a["data"]["batch"] != b["data"]["batch"]
    assert len(_listed(env, line)) == 2, "never deduped by line or seed"
