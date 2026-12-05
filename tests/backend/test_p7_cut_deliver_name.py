"""Lane p7-cut item 4 (PRJ-015, Project decision 10): Deliver's default package name follows the project rule.

No typed name: the package folder is name_for(..., page="deliver", suffix="") in the project output folder and the
film inside keeps the rule's stem + .mp4; two exports get two rule names (the counter moves). A typed name wins
(<name>-<kind>-<date-time>, the film <name>.mp4), the rule's counter does not move for it.
"""
from __future__ import annotations

import re

from tests.backend.test_timeline_export_route import _call, _finish, env  # noqa: F401 - shared fixture

RULE = r"Export-project_deliver_free_(\d+)_\d{8}-\d{6}"


def _export(env, **extra):
    body = dict(env["body"], kind="film", **extra)
    state = _finish(env, _call(env, "continuo_timeline_export", body)["data"])
    assert state["state"] == "done", state
    return state["result"]


def test_default_package_and_film_are_named_by_the_project_rule(env):
    first = _export(env)
    match = re.fullmatch(r"output/" + RULE, first["folder"])
    assert match, first["folder"]
    stem = first["folder"].split("/", 1)[1]
    assert first["files"]["film"] == stem + ".mp4", first["files"]
    assert (env["directory"] / first["folder"] / first["files"]["film"]).is_file()
    second = _export(env)
    again = re.fullmatch(r"output/" + RULE, second["folder"])
    assert again and int(again.group(1)) == int(match.group(1)) + 1, (first["folder"], second["folder"])


def test_a_typed_name_wins_over_the_rule(env):
    typed = _export(env, name="Festival cut")
    assert re.fullmatch(r"output/Festival-cut-film-\d{8}-\d{6}", typed["folder"]), typed["folder"]
    assert typed["files"]["film"] == "Festival-cut.mp4", typed["files"]


def _check(env):
    keep = {k: v for k, v in env["body"].items() if k in {"project_ref", "document", "sources", "music", "range", "timeline_id"}}
    out = _call(env, "continuo_timeline_export_check", keep)
    assert out["http_status"] == 200, out
    return out["data"]


def test_the_check_previews_the_rule_name_the_export_writes(env):
    """Owner after p7-cut: Deliver's Writes line reads the check's package_name, so it must be the export's name."""
    before = _check(env)
    match = re.fullmatch(RULE, before["package_name"])
    assert match and before["package_stamp"] in before["package_name"], before
    first = _export(env)
    stem = first["folder"].split("/", 1)[1]
    assert re.fullmatch(RULE, stem).group(1) == match.group(1), (before["package_name"], stem)
    after = re.fullmatch(RULE, _check(env)["package_name"])
    assert after and int(after.group(1)) == int(match.group(1)) + 1
