"""Lane w21-pv item 6: a kept previz frame records when it was kept (``at``, UTC) for the footer line
"Previz frame of 1.2 · 11:42" (board 6a); anything else in ``kept`` is still refused; a read returns it.
Through the route as Hermes calls it (continuo_previz_write / _read)."""
from __future__ import annotations

import pytest

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SCRIPT = "INT. LIGHTHOUSE - NIGHT\n\nThe lamp turns. KEEPER sits.\n\nCLOSE ON KEEPER\n"
ITEM, SIG = "imgjob_" + "a" * 32, "0123abcd0123abcd"


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _call(env, name, **a):  # noqa: F811
    return _d(env.call(name, project_ref=env.ref, **a))


def _scene(env):  # noqa: F811
    assert _call(env, "continuo_script_import", expected_revision=0, by="hermes", format="fountain", text=SCRIPT).get("saved")
    shots = _call(env, "continuo_script_read", view="structured")["derived"]["shots"]
    return shots[0]["scene"], shots[0]["id"]


def test_kept_records_its_time(env):  # noqa: F811
    scene, shot = _scene(env)
    out = _call(env, "continuo_previz_write", scene=scene, expected_revision=0, set={"kept": {shot: {"item": ITEM, "sig": SIG, "at": "2026-11-05T11:42:07Z"}}})
    assert out["ok"], out
    read = _call(env, "continuo_previz_read", scene=scene)
    assert read["scenes"][scene]["kept"][shot] == {"item": ITEM, "sig": SIG, "at": "2026-11-05T11:42:07Z"}


@pytest.mark.parametrize("bad", [{"at": "11:42"}, {"at": "2026-11-05 11:42:07"}, {"when": "2026-11-05T11:42:07Z"}])
def test_kept_refuses_other_fields(env, bad):  # noqa: F811
    scene, shot = _scene(env)
    out = _call(env, "continuo_previz_write", scene=scene, expected_revision=0, set={"kept": {shot: {"item": ITEM, "sig": SIG, **bad}}})
    assert out.get("ok") is False and out.get("reason_code") == "set_invalid", out


def test_kept_without_time_still_accepted(env):  # noqa: F811
    scene, shot = _scene(env)
    out = _call(env, "continuo_previz_write", scene=scene, expected_revision=0, set={"kept": {shot: {"item": ITEM, "sig": SIG}}})
    assert out["ok"], out
    assert _call(env, "continuo_previz_read", scene=scene)["scenes"][scene]["kept"][shot] == {"item": ITEM, "sig": SIG}
