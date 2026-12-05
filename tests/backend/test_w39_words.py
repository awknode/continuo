"""Lane w39-words: what Hermes did, in the artist's words.

Item 1: one phrase per timeline op, in one table (dashboard/timeline/words.py, its renderer twin
src/timeline/ops/timeline-words.js holds the same table byte for byte). Every registered op has a phrase; no phrase
reads like a tool name; two ops share a phrase only when they are the same action for the artist (SHARED).
"""
from __future__ import annotations

import importlib
import json
import re

from tests.backend.helpers import repository_root
from tests.backend.test_timeline_ops import _PACKAGE, ops

words = importlib.import_module(_PACKAGE + ".words")

# Ops that are one action for the artist and so carry one phrase (the report lists them).
SHARED = {"Speed": {"set_retime", "set_speed_curve"}}


def test_every_registered_op_has_one_phrase():
    assert set(words.OP_PHRASES) == set(ops.OPS), (sorted(set(ops.OPS) - set(words.OP_PHRASES)), sorted(set(words.OP_PHRASES) - set(ops.OPS)))
    assert len(ops.OPS) >= 50


def test_no_phrase_reads_like_a_tool_name():
    for op, phrase in words.OP_PHRASES.items():
        assert phrase and "_" not in phrase and phrase == phrase.strip() and phrase[0].isupper(), (op, phrase)
        assert len(phrase) <= 24 and "," not in phrase and "+" not in phrase and ":" not in phrase, (op, phrase)


def test_two_ops_share_a_phrase_only_when_they_are_one_action():
    by_phrase: dict[str, set[str]] = {}
    for op, phrase in words.OP_PHRASES.items():
        by_phrase.setdefault(phrase, set()).add(op)
    shared = {p: o for p, o in by_phrase.items() if len(o) > 1}
    assert shared == SHARED, shared


def test_the_renderer_twin_holds_the_same_table():
    text = (repository_root() / "desktop/film-suite/src/timeline/ops/timeline-words.js").read_text(encoding="utf-8")
    found = re.search(r"export const OP_WORDS = Object\.freeze\((\{.*?\})\)", text, re.S)
    assert found, "timeline-words.js exports OP_WORDS = Object.freeze({...})"  # the twin of words.OP_PHRASES
    assert json.loads(found.group(1)) == words.OP_PHRASES


# ---- Item 2: the label of an agent write uses those words -------------------------------------------------------------

from tests.backend.test_timeline_routes import api, env  # noqa: E402,F401  (fixtures: an agent on a fresh project)

HERO = ["fit_to_fill", "freeze_frame", "link_sound", "place_audio", "trim_to_picture", "add_marker"]


def _whole_words(label: str) -> bool:
    """Every word of the label is a whole word of one phrase (or the "+N edit(s)" count), never a cut one."""
    body = label.removeprefix("Hermes: ")
    parts = body.split(", ")
    last = parts[-1].rsplit(" +", 1)
    phrases = parts[:-1] + [last[0]]
    count_ok = len(last) == 1 or re.fullmatch(r"1 edit|([2-9]|\d\d+) edits", last[1]) is not None
    return all(p in words.OP_PHRASES.values() for p in phrases) and count_ok


def test_the_hero_six_ops_read_as_three_phrases_and_a_count():
    label = words.label_for([{"op": o} for o in HERO], "hermes")
    assert label == "Hermes: Fit to fill, Freeze frame, Detach sound +3 edits"
    assert "_" not in label and len(label) <= 120 and _whole_words(label)


def test_phrases_are_distinct_in_the_order_done_and_three_need_no_count():
    assert words.label_for([{"op": "trim"}, {"op": "trim"}, {"op": "split"}], "hermes") == "Hermes: Trim, Blade"
    assert words.label_for([{"op": "split"}, {"op": "trim"}, {"op": "swap_take"}], "hermes") == "Hermes: Blade, Trim, Swap take"
    assert words.label_for([{"op": "set_retime"}, {"op": "set_speed_curve"}], "hermes") == "Hermes: Speed"
    assert words.label_for([{"op": "split"}], "artist") == "Blade"


def test_the_count_says_what_it_counts():
    """Lane w39-p2-detail (rule 5): "+1 edit" / "+N edits", never a bare "+N" (it read like the line's "+N more")."""
    assert words.label_for([{"op": o} for o in ["trim", "split", "slip", "roll"]], "hermes") == "Hermes: Trim, Blade, Slip +1 edit"
    assert words.more_edits(0) == "" and words.more_edits(2) == " +2 edits"


def test_every_label_stays_whole_within_the_limit():
    names = sorted(words.OP_PHRASES)
    for n in range(1, len(names) + 1):
        label = words.label_for([{"op": o} for o in names[:n]], "hermes")
        assert len(label) <= 120 and "_" not in label and _whole_words(label), label


def test_a_six_op_apply_by_hermes_is_labelled_in_words_and_answers_its_op_names(env):  # noqa: F811
    ops_ = [{"op": "add_marker", "id": "m9", "frame": 0, "name": "Freeze"}, {"op": "add_audio_track", "role": "effects"},
            {"op": "set_format", "width": 1280, "height": 720}, {"op": "rename_timeline", "name": "Rough cut v2"},
            {"op": "set_marker", "id": "m9", "note": "one sec"}, {"op": "move_marker", "id": "m9", "frame": 10}]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=ops_)
    assert out["ok"], out
    data = out["data"]
    assert data["label"] == "Hermes: Add marker, Add sound track, Format +3 edits"
    assert "_" not in data["label"] and len(data["label"]) <= 120 and _whole_words(data["label"])
    assert [r["op"] for r in data["results"]] == [o["op"] for o in ops_], "the agent keeps its op names in results"
    rows = env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]["revisions"]
    assert (rows[0]["label"], rows[0]["by"]) == ("Hermes: Add marker, Add sound track, Format +3 edits", "hermes")
    dry = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, dry_run=True, ops=[{"op": "move_marker", "id": "m9", "frame": 12}])
    assert dry["data"]["label"] == "Hermes: Move marker"


def test_a_label_the_agent_passes_is_kept_exactly(env):  # noqa: F811
    """Recorded: label 'Lighthouse before the Ferryman' gave the line the artist wants. No table, no +N."""
    ops_ = [{"op": "add_marker", "id": f"m{n}", "frame": n} for n in range(1, 5)] + [{"op": "set_format", "width": 1280, "height": 720},
                                                                                    {"op": "add_audio_track", "role": "effects"}, {"op": "rename_timeline", "name": "x"}]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=ops_, label="Lighthouse before the Ferryman")
    assert out["ok"], out
    assert out["data"]["label"] == "Lighthouse before the Ferryman"
    row = env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]["revisions"][0]
    assert (row["label"], row["by"]) == ("Lighthouse before the Ferryman", "hermes")
    raw = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=[{"op": "set_format", "width": 640, "height": 360}], label="add_marker, trim")
    assert raw["data"]["label"] == "add_marker, trim", "the agent's own text is never rewritten on the way in"
