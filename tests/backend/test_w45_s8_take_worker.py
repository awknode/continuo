"""w45 lane s8 item 3: a queued music or voice take always gets a worker, and a take that could not start is named.

Seen once in the release run's kill test (w45-s6 item 4): a voice resend waited 90 s, no prompt reached the engine,
the product had written the request receipt but no ledger row. Two ways the take worker loses a take were found by
reading it, both proven here deterministically:

1. Lost wake-up: ``_voice_wake_worker`` / ``_music_gen_wake_worker`` asked ``thread.is_alive()``. A worker that had
   already found the queue empty (and released the lock) is still alive until its function returns; a take queued in
   that moment started no worker and stayed ``waiting`` for ever, with no row and no prompt.
2. A take whose start raised before it had a ledger row vanished from the queue: no row, no take entry, nothing in the
   takes list; its caller waited for ever. It is now listed failed with code ``take_not_started`` and the cause.

The release-run repeat (8 kill rounds, every resend sent) is a script-level proof, run by hand.
"""
from __future__ import annotations

import threading
import time
from unittest import mock

from tests.backend.test_voice_routes import _cast, api  # noqa: F401 - shared fixture
from tests.backend.test_voice_routes import env as voice_env  # noqa: F401
from tests.backend.test_w16_mus_routes import env as music_env  # noqa: F401


def _with_paused_exit(api_, queue_name, lock_name):
    """The window of the race, made deterministic. Per take the worker leaves the queue lock three times: after it
    picked the take, after it removed it (queue empty), and after it found no waiting take (queue empty; then it
    returns). The worker is paused right after that third step: it has released the lock and is still alive when the
    next take is queued. Answers (found_empty, go_on, patch)."""
    real = getattr(api_, lock_name)
    queue = getattr(api_, queue_name)
    found_empty, go_on = threading.Event(), threading.Event()
    empty_exits = []

    class Lock:
        def __enter__(self):
            return real.__enter__()

        def __exit__(self, *exc):
            out = real.__exit__(*exc)
            if threading.current_thread().name in ("fs-voice-takes", "fs-music-takes") and not found_empty.is_set():
                if queue:
                    empty_exits.clear()
                else:
                    empty_exits.append(1)
                    if len(empty_exits) == 2:  # removed, then found none: the worker is leaving
                        found_empty.set()
                        go_on.wait(30)
            return out

        def acquire(self, *a, **k):
            return real.acquire(*a, **k)

        def release(self):
            return real.release()
    return found_empty, go_on, mock.patch.object(api_, lock_name, Lock())


def test_voice_a_take_queued_while_the_worker_is_leaving_still_runs(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    found_empty, go_on, patch = _with_paused_exit(env.api, "_VOICE_QUEUE", "_VOICE_QUEUE_LOCK")
    with patch:
        first = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1, values={"seed": 41})
        assert first["ok"], first
        assert found_empty.wait(120), "the worker never finished its first take"
        # the worker found the queue empty and is still alive: a take queued now must still run
        second = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1, values={"seed": 42})
        assert second["ok"], second
        go_on.set()
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        takes = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
        if [t["state"] for t in takes] == ["ready", "ready"]:
            break
        env.settle()
        time.sleep(0.2)
    takes = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
    assert sorted(t["seed"] for t in takes) == [41, 42], takes
    assert [t["state"] for t in takes] == ["ready", "ready"], takes


def test_music_a_take_queued_while_the_worker_is_leaving_still_runs(music_env):  # noqa: F811
    env = music_env
    found_empty, go_on, patch = _with_paused_exit(env.api, "_MUSIC_GEN_QUEUE", "_MUSIC_GEN_QUEUE_LOCK")
    with patch:
        first = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values={"prompt": "Calm guitar", "length": 2, "seed": 4})
        assert first["ok"], first
        assert found_empty.wait(120), "the worker never finished its first take"
        second = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values={"prompt": "Calm piano", "length": 2, "seed": 5})
        assert second["ok"], second
        go_on.set()
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        takes = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
        if len(takes) == 2 and all(t["state"] == "ready" for t in takes):
            break
        env.settle()
        time.sleep(0.2)
    takes = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
    assert sorted(t["state"] for t in takes) == ["ready", "ready"], takes


def test_voice_a_take_that_could_not_start_is_listed_failed_and_the_next_take_runs(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    real = env.api._take_admit
    calls = []

    def admit(store, connection, client_request_id):
        calls.append(client_request_id)
        if len(calls) == 1:
            raise OSError("the ledger folder could not be written")
        return real(store, connection, client_request_id)
    with mock.patch.object(env.api, "_take_admit", side_effect=admit):
        out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=2, values={"seed": 50})
        assert out["ok"], out
        env.settle()
    planned = [p["request_id"] for p in out["data"]["planned"]]
    takes = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
    lost = [t for t in takes if t.get("request_id") == planned[0]]
    assert len(lost) == 1, takes
    assert lost[0]["state"] == "failed" and lost[0]["code"] == "take_not_started", lost
    assert lost[0]["error"] == "The take could not be started", lost  # w45-s19 item 4: the class only in the log
    assert [t["state"] for t in takes if t.get("request_id") != planned[0]] == ["ready"], takes
