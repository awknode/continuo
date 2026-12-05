"""Lane w21-rel AUD-145 (review codex2-architecture finding 6): Music generate takes an optional caller-stable
request_id (reference: /generation submit client_request_id and /projects/timeline/apply request_id). The same id
with the same request returns the batch it made (replayed, nothing queued again); the same id with another request
refuses request_id_reused; without an id every call is a new batch (never deduped by prompt or seed). The receipt
is durable before anything is queued. Engine: the existing FakeEngine (no model runs)."""
from __future__ import annotations

from tests.backend.test_w16_mus_routes import _takes, api, env  # noqa: F401 - pytest fixtures

SA3 = {"prompt": "harbour at dawn", "length": 2, "bpm": 90}


def _generate(env, **extra):
    return env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values=dict(SA3), **extra)


def test_same_request_id_and_request_returns_the_first_batch(env):
    first = _generate(env, count=2, request_id="w21_rel_music_01")
    assert first["ok"], first
    again = _generate(env, count=2, request_id="w21_rel_music_01")
    env.settle()
    assert again["ok"], again
    assert again["data"]["takes"] == first["data"]["takes"]
    assert again["data"]["replayed"] is True and first["data"]["replayed"] is False
    assert len(_takes(env)) == 2, "a retry with the same id queues nothing"


def test_same_request_id_with_another_request_refuses(env):
    assert _generate(env, request_id="w21_rel_music_02")["ok"]
    other = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1",
                     values={**SA3, "prompt": "a storm"}, request_id="w21_rel_music_02")
    env.settle()
    assert other["ok"] is False and other["data"]["error"]["code"] == "request_id_reused", other
    assert len(_takes(env)) == 1


def test_without_a_request_id_every_call_is_a_new_batch(env):
    a = _generate(env)
    b = _generate(env)
    env.settle()
    assert a["ok"] and b["ok"]
    assert {t["take_id"] for t in a["data"]["takes"]}.isdisjoint({t["take_id"] for t in b["data"]["takes"]})
    assert len(_takes(env)) == 2, "never deduped by prompt or seed"


def test_the_receipt_survives_a_restart_of_the_queue(env):
    first = _generate(env, request_id="w21_rel_music_03")
    env.settle()
    with env.api._MUSIC_GEN_QUEUE_LOCK:
        env.api._MUSIC_GEN_QUEUE.clear()  # the in-memory queue is gone (a restart); the receipt is on disk
    again = _generate(env, request_id="w21_rel_music_03")
    assert again["data"]["takes"] == first["data"]["takes"] and again["data"]["replayed"] is True


def test_a_malformed_request_id_is_refused(env):
    bad = _generate(env, request_id="no spaces allowed")
    assert bad["ok"] is False
    assert len(_takes(env)) == 0
