"""Volume keys + auto_duck fixture cases (lane fs-duck), imported by build_fixtures.py.

Hand numbers (24/1, defaults: look-ahead 250 ms = 6 f, attack 250 ms = 6 f, hold 500 ms = 12 f,
release 600 ms = 14.4 -> 14 f, depth 12 dB). Key sounds: a1 VOICE 30-78 (src 0), a2 VOICE 200-224
(src 60 = 2500 ms), c2's own sound (t2, on) 96-216 (src 40 = 1666.7 ms). Speech:
VOICE [0,1000] ms -> a1 30-54 (a2 starts later in the file: none); VOICE [3000,3500] -> a2 212-224
(a1 has ended); t2 [2000,2500] -> c2 96+8=104 .. 96+20=116. Ducks:
  30-54   -> 24 0 | 30 -12 | 66 -12 (54+12) | 80 0
  104-116 -> 98 0 | 104 -12 | 128 -12 | 142 0
  212-224 -> 206 0 | 212 -12 | 236 -12 | 250 0
on mu1 (A2 music 0-300, src 0 = record) as source frames.
"""
from __future__ import annotations

import copy

SPEECH = {"file:" + "d" * 64: [[0, 1000], [3000, 3500]], "t2": [[2000, 2500]]}
POINTS = [(24, 0), (30, -12), (66, -12), (80, 0), (98, 0), (104, -12), (128, -12), (142, 0), (206, 0), (212, -12), (236, -12), (250, 0)]


def volume_cases(a, sound, SONG, ops, schema, run, refuse, invalid):
    duck = copy.deepcopy(a)
    duck["timelines"][0]["tracks"][4]["items"] = [sound("mu1", SONG, 960, 0, 300, 0)]
    schema.validate_state(duck)
    keyed = ops.apply_op(duck, {"op": "auto_duck", "speech": SPEECH})[0]
    locked = copy.deepcopy(duck)
    locked["timelines"][0]["tracks"][4]["locked"] = True
    no_music = copy.deepcopy(a)
    del no_music["timelines"][0]["tracks"][4]
    unordered = copy.deepcopy(keyed)
    unordered["timelines"][0]["tracks"][4]["items"][0]["volume_keys"][1]["source_frame"] = 10
    empty_keys = copy.deepcopy(duck)
    empty_keys["timelines"][0]["tracks"][4]["items"][0]["volume_keys"] = []
    bad_step = copy.deepcopy(keyed)
    bad_step["timelines"][0]["tracks"][4]["items"][0]["volume_keys"][0]["gain_db"] = -3.25
    past_end = copy.deepcopy(keyed)
    past_end["timelines"][0]["tracks"][4]["items"][0]["volume_keys"][-1]["source_frame"] = 961
    bad_duck = copy.deepcopy(keyed)
    bad_duck["timelines"][0]["tracks"][4]["duck"]["depth_db"] = 0
    def keys(points, auto=True, **hand):
        out = {f: {"source_frame": f, "gain_db": v, "auto": auto} for f, v in points}
        for f, v in hand.items():
            out[int(f[1:])] = {"source_frame": int(f[1:]), "gain_db": v, "auto": False}
        return [out[f] for f in sorted(out)]

    six = [(f, -6 if v else 0) for f, v in POINTS]
    late = [(18, 0), (24, -12), (66, -12), (80, 0), (92, 0), (98, -12), (128, -12), (142, 0), (200, 0), (206, -12), (236, -12), (250, 0)]
    params = {"depth_db": 12, "attack_ms": 250, "release_ms": 600, "lookahead_ms": 250, "hold_ms": 500}
    return [
        run("auto_duck keys the music under every dialogue source (A1 + clip sound), look-ahead before the word", duck,
            [{"op": "auto_duck", "speech": SPEECH}],
            [["mu1", "volume_keys", keys(POINTS)], ["@result:0:regions", None, 3], ["@result:0:auto_keys", None, 12],
             ["@result:0:params", None, params]]),
        run("a hand key survives a re-run; the re-run replaces only auto keys", keyed, [
            {"op": "set_volume_key", "clip": "mu1", "source_frame": 150, "gain_db": -3},
            {"op": "auto_duck", "speech": SPEECH, "depth_db": 6},
        ], [["mu1", "volume_keys", keys(six, f150=-3)], ["@result:1:params", None, {**params, "depth_db": 6}]], steps=True),
        run("moving an auto key by hand makes it a hand key that the next run keeps", keyed, [
            {"op": "set_volume_key", "clip": "mu1", "source_frame": 33, "gain_db": -9, "from_frame": 30},
            {"op": "auto_duck", "speech": SPEECH},
        ], [["mu1", "volume_keys", keys(POINTS, f33=-9)]]),
        run("a run takes the track's last parameters (re-run without arguments)", keyed, [
            {"op": "auto_duck", "speech": SPEECH, "lookahead_ms": 500},
            {"op": "auto_duck", "speech": SPEECH},
        ], [["mu1", "volume_keys", keys(late)], ["@result:1:params", None, {**params, "lookahead_ms": 500}]]),
        run("a split music clip: each part keys its own source frames, the cut edge holds the level", duck, [
            {"op": "split", "at_frame": 60, "tracks": ["A2"]}, {"op": "auto_duck", "speech": SPEECH},
        ], [["mu1", "volume_keys", keys([(24, 0), (30, -12), (60, -12)])], ["a4", "volume_keys", keys([(60, -12)] + POINTS[2:])]]),
        run("keys sit in source frames: moving the music keeps them on the same sound", keyed,
            [{"op": "move", "clips": ["mu1"], "delta": 10}], [["@start:mu1", None, 10], ["mu1", "volume_keys", keys(POINTS)]]),
        run("clear_volume_keys auto_only on the track keeps hand keys and turns ducking off", keyed, [
            {"op": "set_volume_key", "clip": "mu1", "source_frame": 150, "gain_db": -3},
            {"op": "clear_volume_keys", "track": "A2", "auto_only": True},
        ], [["mu1", "volume_keys", keys([], f150=-3)], ["@result:1:removed", None, 12]]),
        run("removing the last key drops the field (the clip reads as before)", duck, [
            {"op": "set_volume_key", "clip": "mu1", "source_frame": 10, "gain_db": -6},
            {"op": "remove_volume_key", "clip": "mu1", "source_frame": 10},
        ], [["mu1", "volume_keys", None]]),
        refuse("auto_duck without a music track is refused", no_music, [{"op": "auto_duck", "speech": SPEECH}], "no_target", 0),
        refuse("auto_duck on a locked music track is refused", locked, [{"op": "auto_duck", "speech": SPEECH}], "locked", 0),
        refuse("auto_duck needs the speech of every dialogue source", duck, [{"op": "auto_duck", "speech": {"t2": [[0, 10]]}}], "no_speech", 0),
        refuse("speech regions must rise", duck, [{"op": "auto_duck", "speech": {**SPEECH, "t2": [[500, 400]]}}], "invalid_op", 0),
        refuse("a volume key on a picture clip is refused", duck, [{"op": "set_volume_key", "clip": "c1", "source_frame": 0, "gain_db": -3}], "invalid_op", 0),
        refuse("a volume key past the end of the sound is refused", duck, [{"op": "set_volume_key", "clip": "mu1", "source_frame": 961, "gain_db": -3}], "invalid_op", 0),
        refuse("removing a key that is not there is refused", keyed, [{"op": "remove_volume_key", "clip": "mu1", "source_frame": 31}], "not_found", 0),
        invalid("volume keys rise strictly in source frames", unordered, "invalid_timeline"),
        invalid("no keys = no field (an empty list is refused)", empty_keys, "invalid_timeline"),
        invalid("a key gain is a 0.1 dB step", bad_step, "invalid_timeline"),
        invalid("a key lies inside the sound", past_end, "invalid_timeline"),
        invalid("a duck depth is at least 0.1 dB", bad_duck, "invalid_timeline"),
    ]
