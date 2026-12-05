"""w28-fix item 0b (P1 HER-089): continuo_timeline_read detail "summary" on a document whose cut nests another cut
(clip source {kind: "cut", ref: "tl_1"}) answered HTTP 500: summary_of() looked the nested cut up in the short media
refs, which refs_of() leaves out on purpose (w23-bins: a nested cut is no media). The row of a nested cut is
[id, "cut", label, start, end, <cut id unshortened>], like every other row; the media refs stay media only.
Reference: Resolve / Premiere list a nested timeline / sequence by its own name in the parent's track list.
"""
from __future__ import annotations

from tests.backend.test_w23_bins_cuts import document, nested, two_cuts


def test_a_nested_cut_is_a_summary_row_with_its_cut_id():
    state, _ = nested(two_cuts())
    answer = document.summary_of({"exists": True, "revision": 3, "state": state})
    film = next(t for t in answer["timelines"] if t["id"] == "tl_2")
    [row] = film["tracks"][0]["items"]
    assert row[1:6] == ["cut", "Scene 1", 0, 72, "tl_1"], row
    scene = next(t for t in answer["timelines"] if t["id"] == "tl_1")
    assert [r[1] for r in scene["tracks"][0]["items"]] == ["take", "take"]  # media rows keep their short refs


def test_refs_of_stays_media_only():
    """The export resolver and /projects/timeline/refs read refs_of(): a nested cut is no media file there."""
    state, _ = nested(two_cuts())
    assert all(entry["kind"] != "cut" for entry in document.refs_of(state).values())
    assert "tl_1" not in document.refs_of(state)
