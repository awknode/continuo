"""w31-fix4 item 4 (P1 HER-090): fit_to_beats says why it left a clip alone.

The owner's case (Sample film 9 Teaser): the song placed on A1 at frame 0, 8 s (192 frames) long, from 24 s into the
recording (source_in 576); its map has beats every 1 s from 0.28 s (60 BPM). Eight V1 clips. Answer was fitted 3
(c7 -> frame 79 beat 27, c15 -> 103 beat 28, c8 -> 175 beat 31, residual -280000 each) and skipped 5 with no reason.

Beat 27 is 27.28 s into the recording = 3.28 s into the placed range = frame 78.72 -> 79, residual -0.28 frame: the index
counts from the start of the song FILE, so 79 is right; the answer now also carries the beat's song time and where the
song sits on the cut. Every skipped clip names its reason. Reference: Premiere "Automate to Sequence" and Resolve's beat
markers report what a beat edit did.
"""
from __future__ import annotations

from tests.backend.test_timeline_ops import ops, schema  # the package loader that leaves sys.path alone

SHA, MAP = "b" * 64, "a" * 64


def _map():
    return {"map_id": MAP, "track_sha256": SHA, "beats": [{"time_seconds": round(n + 0.28, 2)} for n in range(60)],
            "downbeats": [], "sections": []}


def _clip(ident, duration):
    return {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "take", "ref": "t-" + ident},
            "source_in_frame": 0, "source_rate": {"num": 24, "den": 1},
            "media_info": {"frames": 400, "width": 1280, "height": 704, "has_audio": False},
            "audio": "off", "enabled": True, "label": "", "note": "", "anchors": {"in": None, "out": None}}


def _case():
    state = schema.default_state()
    timeline = state["timelines"][0]
    names = ["c7", "c15", "c8", "c2", "c3", "c4", "c5", "c6"]
    lengths = [80, 24, 72, 48, 48, 48, 48, 48]
    timeline["tracks"][0]["items"] = [_clip(n, d) for n, d in zip(names, lengths)]
    state, _ = ops.apply_op(state, {"op": "place_music", "track_sha256": SHA, "map_id": MAP, "duration_frames": 192,
                                    "record_start_frame": 0, "source_in_frame": 576})
    return state, names


def test_the_owners_teaser_case_fits_three_and_names_why_five_stay():
    state, names = _case()
    _state, result = ops.apply_op(state, {"op": "fit_to_beats", "clips": names, "grid": "beat", "map": _map()})
    got = [(f["clip"], f["frame"], f["index"], f["residual_ppm"], f["song_seconds"]) for f in result["fitted"]]
    assert got == [("c7", 79, 27, -280000, 27.28), ("c15", 103, 28, -280000, 28.28), ("c8", 175, 31, -280000, 31.28)], got
    assert result["song"] == {"first_frame": 0, "last_frame": 192, "source_in_frame": 576, "events": 8}, result["song"]
    reasons = {row["clip"]: row["reason"] for row in result["skipped"]}
    assert reasons == {"c2": "past_last_beat", "c3": "past_song_end", "c4": "past_song_end", "c5": "past_song_end", "c6": "past_song_end"}, result["skipped"]
    assert all(type(row) is dict and row.get("reason") for row in result["skipped"])
    assert result["note"] == ("Fitted 3 of 8 clips to beats; the song covers frames 0-192 of the cut (8 beats). "
                              "Not moved: 1 start after its last beat, 4 start after the song ends."), result["note"]


def test_a_clip_whose_media_ends_before_the_next_beat_says_so():
    state = schema.default_state()
    timeline = state["timelines"][0]
    short = _clip("c1", 10)
    short["media_info"]["frames"] = 12  # 2 frames of handle; first beat at frame 7, the next at 31
    timeline["tracks"][0]["items"] = [_clip("c0", 8), short]
    state, _ = ops.apply_op(state, {"op": "place_music", "track_sha256": SHA, "map_id": MAP, "duration_frames": 192, "source_in_frame": 576})
    _state, result = ops.apply_op(state, {"op": "fit_to_beats", "clips": ["c1"], "grid": "beat", "map": _map()})
    assert result["fitted"] == [] and result["skipped"] == [{"clip": "c1", "reason": "no_beat_in_reach", "reach_frame": 20, "next_event_frame": 31}], result
