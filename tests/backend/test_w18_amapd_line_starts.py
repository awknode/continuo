"""Lane w18-amapd D4 (owner decision, AUD-138): line starts snap to vocal onsets and may shorten the previous line's LAST
word.  The owner allows the snap to end that word at the new start - 20 ms, never before the word's start + 80 ms; a
start never moves later than recognised and lines never reorder; LINES_RULE becomes lines-5 so stored maps migrate
(the AUD-139 words-only path).  Literal data: the word / line times of song B and song-a as faster-whisper
large-v3 transcribed them on the bench and the onsets of their vocal stems (the same literals as
test_w18_amapc_onsets.py; no audio, no word text).
"""
from __future__ import annotations

import copy
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SM = ROOT / "backend" / "film-suite" / "dashboard" / "music_core" / "song_map.py"
DATA = ROOT / "tests" / "backend" / "test_w18_amapc_onsets.py"


def _load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _sm():
    return _load(SM, "film_suite_song_map_w18amapd")


D = _load(DATA, "w18amapc_onsets_data_for_amapd")


def _run(words, lines, onsets):
    ws = [{"word": f"w{i}", "start": a, "end": b} for i, (a, b) in enumerate(words)]
    ls = [{"text": f"line {i}", "start": a, "end": b} for i, (a, b) in enumerate(lines)]
    before = copy.deepcopy(ws)
    _sm().snap_line_starts(ls, ws, onsets)
    return before, ws, ls


def table(words, lines, onsets):
    """line | recognised start | onset | new start | previous word end before / after (the report's table)."""
    before, ws, ls = _run(words, lines, onsets)
    rows = []
    for i, ((a, _b), ln) in enumerate(zip(lines, ls)):
        k = next(j for j, w in enumerate(before) if abs(w["start"] - a) < 1e-6)
        prev = (before[k - 1]["end"], ws[k - 1]["end"]) if k > 0 else (None, None)
        near = [o for o in onsets if a - 1.6 <= o <= a + 0.3]
        rows.append((i + 1, a, near[-1] if near else None, ln["start"], prev[0], prev[1]))
    return rows


def _rule_holds(before, ws, ls, lines):
    starts = [w["start"] for w in ws]
    assert all(starts[i] <= starts[i + 1] for i in range(len(starts) - 1))                 # no word reordered
    assert [ln["start"] for ln in ls] == sorted(ln["start"] for ln in ls)                    # no line reordered
    for (a, _b), ln in zip(lines, ls):
        assert ln["start"] <= a + 1e-9                                                        # never later than recognised
    for w0, w1 in zip(before, ws):
        if w1["end"] != w0["end"]:                                                            # a shortened word: the D4 bounds
            nxt = next(x for x in ws if x["start"] > w1["start"])
            assert w1["end"] == pytest.approx(nxt["start"] - 0.02, abs=1e-6)
            assert w1["end"] >= w1["start"] + 0.08 - 1e-9
            assert w1["end"] < w0["end"]
    for i in range(len(ws) - 1):
        assert ws[i]["end"] <= ws[i + 1]["start"] + 1e-9 or before[i]["end"] > before[i + 1]["start"]  # no new overlap


def test_its_only_love_lines_snap_and_the_previous_word_yields():
    """Red on 5ed5e956 (lines-4 kept 24.55: the onset 24.12 lay before the touching previous word end 24.31).  With the
    owner's bounds the previous word [23.23, 24.31] ends at 24.10; the onsets 48.52 / 58.12 / 66.52 stay out of reach:
    each lies before the previous word's own start + 80 ms (48.70 / 58.29 / 66.65), so those starts keep their time."""
    before, ws, ls = _run(D.IOL_WORDS, D.IOL_LINES, D.IOL_ONSETS)
    _rule_holds(before, ws, ls, D.IOL_LINES)
    moved = {a: ln["start"] for (a, _b), ln in zip(D.IOL_LINES, ls) if ln["start"] != a}
    assert moved == {24.55: 24.12}
    cut = [(w0["start"], w0["end"], w1["end"]) for w0, w1 in zip(before, ws) if w0["end"] != w1["end"]]
    assert cut == [(23.23, 24.31, 24.1)]
    assert ls[3]["end"] == 24.1                       # the previous line ended with that word: it ends there too
    for t in (49.98, 58.71, 67.09):
        assert next(ln["start"] for (a, _b), ln in zip(D.IOL_LINES, ls) if a == t) == t


def test_song_a_first_20_lines_hold_the_rule():
    before, ws, ls = _run(D.SONG_A_WORDS, D.SONG_A_LINES, D.SONG_A_ONSETS)
    _rule_holds(before, ws, ls, D.SONG_A_LINES)
    moved = [(a, ln["start"]) for (a, _b), ln in zip(D.SONG_A_LINES, ls) if ln["start"] != a]
    assert (15.09, 13.5) in moved and (252.69, 251.2) in moved


def test_a_start_never_moves_later_than_recognised():
    """lines-4 moved song A's first line 0.0 -> 0.26 (later than recognised); the owner forbids that."""
    _before, _ws, ls = _run(D.SONG_A_WORDS, D.SONG_A_LINES, D.SONG_A_ONSETS)
    assert ls[0]["start"] == 0.0


def test_the_previous_word_never_ends_before_its_start_plus_80_ms():
    words = [[10.0, 10.5], [10.5, 11.0], [11.0, 11.5]]
    lines = [[10.0, 10.5], [10.5, 11.5]]
    _b, ws, ls = _run(words, lines, [10.05])          # 10.05 - 0.02 < 10.0 + 0.08: not allowed
    assert ls[1]["start"] == 10.5 and ws[0]["end"] == 10.5
    _b, ws, ls = _run(words, lines, [10.2])           # allowed: the word ends at 10.18
    assert ls[1]["start"] == 10.2 and ws[0]["end"] == 10.18 and ls[0]["end"] == 10.18


def test_the_line_rule_is_lines_5_so_stored_maps_migrate():
    sm = _sm()
    assert sm.LINES_RULE == "lines-5"
    assert sm.SNAP_GAP_S == 0.02 and sm.SNAP_MIN_WORD_S == 0.08
