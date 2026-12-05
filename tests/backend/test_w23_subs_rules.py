"""Lane w23-subs (CUT-173 / CUT-011): the pure subtitle rules, edits and SRT / WebVTT writers.

Reference: a design study. Numbers from the Netflix Timed Text Style Guide (42 characters per line, two
lines, max 7 s, 2-frame gap, chaining under 0.5 s, line breaks never after an article) with the task's 1 s minimum and
17 cps; FCP's split / Premiere's merge as edit verbs; Resolve / Premiere SRT and WebVTT sidecars.
"""
from __future__ import annotations

import importlib.util
import re
import sys
from fractions import Fraction
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_PATH = ROOT / "backend" / "film-suite" / "dashboard" / "timeline_export" / "subtitles.py"


def _load():
    spec = importlib.util.spec_from_file_location("w23_subs_pure", _PATH)
    module = importlib.util.module_from_spec(spec)
    sys.modules["w23_subs_pure"] = module
    spec.loader.exec_module(module)
    return module


S = _load()
R24 = {"num": 24, "den": 1}
R2997 = {"num": 30000, "den": 1001}

# Test dialogue written for this test (no song, no artist text).
LINES = ("The harbour lights went out at nine. Nobody on the pier saw who cut the cable. "
         "We need the ferry log before the tide turns, and we need it tonight.")


def _words(text=LINES, rate=R24, start=24, word_frames=7, gap=2, pauses=()):
    out, at = [], start
    for i, w in enumerate(text.split()):
        out.append({"w": w, "start": at, "end": at + word_frames})
        at += word_frames + gap + (36 if i in pauses else 0)
    return out


def _classic():
    return dict(S.PRESETS["classic"]["rules"])


def test_cues_follow_the_netflix_limits_lines_chars_duration_gap():
    rules = _classic()
    cues = S.build_cues(_words(pauses={6}), rate=R24, rules=rules)
    assert len(cues) >= 3
    for cue in cues:
        lines = S.layout_lines(cue["text"], rules)
        assert 1 <= len(lines) <= 2, lines
        assert all(len(line) <= 42 for line in lines), lines
        assert cue["end"] - cue["start"] <= 7 * 24
    for a, b in zip(cues, cues[1:]):
        assert b["start"] - a["end"] >= 2, (a, b)       # the 2-frame minimum gap
    # a 1.5 s pause after "nine." starts a new cue
    assert any(c["text"].endswith("nine.") for c in cues)


def test_minimum_duration_and_reading_speed_extend_the_out_time():
    rules = _classic()
    words = [{"w": "Stop.", "start": 48, "end": 54}]
    cue = S.build_cues(words, rate=R24, rules=rules)[0]
    assert cue["end"] - cue["start"] >= 24           # >= 1 s
    long = [{"w": w, "start": 100 + i * 3, "end": 102 + i * 3} for i, w in enumerate("We need the ferry log before the tide turns".split())]
    cue = S.build_cues(long, rate=R24, rules=rules)[0]
    chars = len(cue["text"].replace("\n", " "))
    assert Fraction(chars) / (Fraction(cue["end"] - cue["start"], 24)) <= 17 + Fraction(1, 100)


def test_chaining_closes_a_short_gap_to_two_frames():
    rules = _classic()
    words = [{"w": "One.", "start": 0, "end": 30}, {"w": "Two", "start": 40, "end": 60}, {"w": "words.", "start": 60, "end": 80}]
    rules["pause_seconds"] = 0.3
    cues = S.build_cues(words, rate=R24, rules=rules)
    assert len(cues) == 2
    assert cues[1]["start"] - cues[0]["end"] == 2


def test_a_cue_does_not_hang_over_a_picture_cut_the_speech_does_not_cross():
    rules = _classic()
    words = [{"w": "Look", "start": 0, "end": 10}, {"w": "there.", "start": 10, "end": 20}]
    cue = S.build_cues(words, rate=R24, rules=rules, cuts=[22])[0]
    assert cue["end"] == 22                           # min 1 s would be 24: the cut wins
    # speech on both sides of a cut is split there
    words = [{"w": "First", "start": 0, "end": 10}, {"w": "shot", "start": 11, "end": 20}, {"w": "second", "start": 26, "end": 36}, {"w": "shot", "start": 37, "end": 46}]
    cues = S.build_cues(words, rate=R24, rules=rules, cuts=[24])
    assert [c["text"] for c in cues] == ["First shot", "second shot"]


def test_line_break_never_after_an_article_and_prefers_punctuation():
    rules = _classic()
    lines = S.layout_lines("Nobody on the pier saw who cut the cable, so we wait.", rules)
    assert len(lines) == 2 and lines[0].endswith("cable,"), lines
    lines = S.layout_lines("We need the ferry log before the tide turns tonight", rules)
    assert not lines[0].split()[-1].lower() in {"the", "a", "an"}, lines


def test_social_preset_is_word_by_word_with_an_active_word():
    rules = dict(S.PRESETS["social"]["rules"])
    cues = S.build_cues(_words(), rate=R24, rules=rules)
    assert all(len(c["words"]) <= 3 for c in cues)
    entry = {"track": S.default_track("social"), "cues": cues}
    states = S.states(entry)
    assert len(states) == sum(len(c["words"]) for c in cues)
    first = cues[0]
    assert [s["active"] for s in states if s["cue"] == first["id"]] == list(range(len(first["words"])))
    assert states[1]["start"] == first["words"][1]["start"]


def test_srt_and_vtt_are_frame_exact_against_the_cut_at_24_and_29_97():
    for rate in (R24, R2997):
        cues = S.build_cues(_words(rate=rate), rate=rate, rules=_classic())
        text = S.srt(cues, rate, _classic())
        parsed = S.parse_srt(text)
        assert len(parsed) == len(cues)
        for (a, b, _t), cue in zip(parsed, cues):
            assert S.frame_of_ms(a, rate) == cue["start"] and S.frame_of_ms(b, rate) == cue["end"]
        web = S.vtt(cues, rate, _classic(), S.default_track()["style"])
        assert web.startswith("WEBVTT\n\n")
        stamps = re.findall(r"(\d\d):(\d\d):(\d\d)\.(\d{3}) --> (\d\d):(\d\d):(\d\d)\.(\d{3})", web)
        assert len(stamps) == len(cues)
        for g, cue in zip(stamps, cues):
            g = [int(x) for x in g]
            assert S.frame_of_ms((g[0] * 3600 + g[1] * 60 + g[2]) * 1000 + g[3], rate) == cue["start"]
            assert S.frame_of_ms((g[4] * 3600 + g[5] * 60 + g[6]) * 1000 + g[7], rate) == cue["end"]


def test_frame_to_ms_round_trips_for_every_frame_of_an_hour_at_29_97():
    for f in range(0, 30 * 3600, 7):
        assert S.frame_of_ms(S.ms_of(f, R2997), R2997) == f


def _entry():
    cues = S.build_cues(_words(pauses={6}), rate=R24, rules=_classic())
    return {"track": S.default_track(), "cues": cues}


def test_edit_verbs_text_times_move_split_merge_delete_add():
    entry = _entry()
    first, second = entry["cues"][0], entry["cues"][1]
    out, _ = S.apply_ops(entry, [{"op": "set_text", "id": first["id"], "text": "The harbor lights went out at nine."}], by="artist", rate=R24)
    cue = out["cues"][0]
    assert cue["text"] == "The harbor lights went out at nine." and cue["edited"] and cue["by"] == "artist"
    assert [w["start"] for w in cue["words"]] == [w["start"] for w in first["words"]]   # same word count keeps times
    out, _ = S.apply_ops(out, [{"op": "move", "id": first["id"], "delta": -4}], by="artist", rate=R24)
    assert out["cues"][0]["start"] == first["start"] - 4
    out, res = S.apply_ops(out, [{"op": "split", "id": first["id"], "at_frame": first["words"][3]["start"] - 4}], by="hermes", rate=R24)
    left, right = out["cues"][0], out["cues"][1]
    assert left["text"].split() == "The harbor lights".split() and right["text"].startswith("went")   # word-wise, not a copy
    assert left["end"] == right["start"]
    out, res = S.apply_ops(out, [{"op": "merge", "ids": [left["id"], right["id"]]}], by="hermes", rate=R24)
    assert out["cues"][0]["text"] == "The harbor lights went out at nine." and out["cues"][0]["by"] == "hermes"
    out, _ = S.apply_ops(out, [{"op": "set_times", "id": second["id"], "end": second["end"] - 6}], by="artist", rate=R24)
    out, _ = S.apply_ops(out, [{"op": "delete", "id": second["id"]}], by="artist", rate=R24)
    assert second["id"] not in [c["id"] for c in out["cues"]]
    out, res = S.apply_ops(out, [{"op": "add", "start": 0, "end": 20, "text": "[Waves]"}], by="artist", rate=R24)
    assert out["cues"][0]["text"] == "[Waves]"


def test_edits_refuse_overlap_unknown_cue_and_empty_text_atomically():
    entry = _entry()
    a, b = entry["cues"][0], entry["cues"][1]
    for ops, code in (([{"op": "set_times", "id": a["id"], "end": b["start"] + 5}], "overlap"),
                      ([{"op": "set_text", "id": "st-00000000", "text": "x"}], "cue_unknown"),
                      ([{"op": "set_text", "id": a["id"], "text": "  "}], "text_empty"),
                      ([{"op": "merge", "ids": [a["id"], entry["cues"][2]["id"]]}], "not_adjacent"),
                      ([{"op": "set_text", "id": a["id"], "text": "ok"}, {"op": "move", "id": a["id"], "delta": -10_000}], "invalid_op")):
        with pytest.raises(S.SubtitleRefusal) as exc:
            S.apply_ops(entry, ops, by="artist", rate=R24)
        assert exc.value.reason_code == code
    assert entry["cues"][0] == a                          # nothing changed


def test_edited_cues_survive_a_new_transcription_of_their_range():
    entry = _entry()
    fixed = entry["cues"][0]
    out, _ = S.apply_ops(entry, [{"op": "set_text", "id": fixed["id"], "text": "The harbor lights went out at nine sharp."}], by="artist", rate=R24)
    fresh = S.build_cues(_words(pauses={6}), rate=R24, rules=_classic())
    merged, counts = S.merge_transcription(out["cues"], fresh, 0, 10_000)
    texts = [c["text"] for c in merged]
    assert "The harbor lights went out at nine sharp." in texts
    assert counts["kept_edited"] == 1 and counts["replaced"] == len(out["cues"]) - 1
    for a, b in zip(merged, merged[1:]):
        assert a["end"] <= b["start"]


def test_document_check_rejects_overlap_and_bad_words():
    entry = _entry()
    doc = {"schema": S.SCHEMA, "revision": 1, "timelines": {"tl_1": entry}}
    assert S.check_document(doc) is None
    bad = {"schema": S.SCHEMA, "revision": 1, "timelines": {"tl_1": {**entry, "cues": [entry["cues"][1], entry["cues"][0]]}}}
    assert "overlaps" in S.check_document(bad)
    cue = dict(entry["cues"][0], words=[{"w": "x", "start": 0, "end": 1}])
    assert "words" in S.check_document({"schema": S.SCHEMA, "revision": 1, "timelines": {"tl_1": {**entry, "cues": [cue]}}})


def test_crop_rebases_cues_to_an_export_range():
    entry = _entry()
    c = entry["cues"][1]
    out = S.crop(entry, c["start"] + 3, c["start"] + 3 + 240)
    assert out["cues"][0]["start"] == 0 and out["cues"][0]["id"] == c["id"]


def test_qc_flags_reading_speed_and_length():
    rules = _classic()
    flags = S.qc({"id": "st-00000001", "start": 0, "end": 12, "text": "This line is far too long to read in half a second", "words": [], "edited": True, "by": "artist"}, R24, rules)
    assert "cps" in flags and "short" in flags


def test_a_moved_edited_cue_keeps_its_speech_out_of_a_new_transcription():
    """w23-subs routes: a cue moved by hand still stands for its words; a new transcription leaves no fragment of the
    same speech beside it (the trimmed remainder would be a duplicate line)."""
    words = [{"w": w, "start": 52 + 7 * i, "end": 58 + 7 * i} for i, w in enumerate("Where is the ferry log.".split())]
    fresh = S.build_cues(words, rate=R24, rules=_classic())
    assert len(fresh) == 1
    moved = dict(fresh[0], start=fresh[0]["start"] + 6, end=fresh[0]["end"] + 6, edited=True, by="artist",
                 words=[dict(w, start=w["start"] + 6, end=w["end"] + 6) for w in fresh[0]["words"]], text="Where is the ferry logbook?")
    again = S.build_cues(words, rate=R24, rules=_classic(), taken=[moved["id"]])
    merged, counts = S.merge_transcription([moved], again, 0, 10_000)
    assert [c["text"] for c in merged] == ["Where is the ferry logbook?"] and counts["added"] == 0 and counts["kept_edited"] == 1
