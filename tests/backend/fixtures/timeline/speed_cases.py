"""Speed curves and holds (lane w6-tempo), imported by build_fixtures.py.

Hand numbers from base(): c2 t2 (361 f, 24 fps on a 24 fps cut: q = 1) in 40 x120 at 96; total 486.

ramp 100 -> 50 at 48 -> 200 at 96 (linear): P(48) = 48 * 75 % = 36 (source 76), P(96) = 36 + 48 * 125 % = 96
  (source 136); the clip keeps its 120 source frames: 96 + 2 d <= 120 -> d = 12, so 108 frames; total 474.
hold at 24 for 12 on 100 %: frames 24..35 show source 64 (40 + 24), then 100 % again: 24 + d <= 120 -> 96,
  so 36 + 96 = 132 frames; total 498.
snap the 48 key to the nearest beat (112 bpm: beat 11 at 11 * 60/112 s = 141.43 f -> 141, residual
  +0.428571 f): the key lands on record 141 = clip frame 45; P(45) = 45 * 75 % = 33.75 (source 73),
  P(96) = 33.75 + 51 * 125 % = 97.5 (source 137), 97.5 + 2 d <= 120 -> d = 11: 107 frames.
remove the 48 key of the ramp: 100 -> 200 over 96: P(96) = 96 * 150 % = 144 > 120 -> the key would lie past
  the end: refused (speed_curve).
"""
from __future__ import annotations


def speed_cases(b, mapped, music_map, ops, run, refuse):
    ramp_keys = [{"frame": 0, "percent": 100}, {"frame": 48, "percent": 50}, {"frame": 96, "percent": 200}]
    ramp = ops.apply_op(b, {"op": "set_speed_curve", "clip": "c2", "keys": ramp_keys})[0]
    held = ops.apply_op(b, {"op": "add_hold", "clip": "c2", "frame": 24, "duration_frames": 12})[0]
    mapped_ramp = ops.apply_op(mapped, {"op": "set_speed_curve", "clip": "c2", "keys": ramp_keys})[0]
    m = music_map
    return [
        run("a ramp keeps the source range; the length follows the integral", b,
            [{"op": "set_speed_curve", "clip": "c2", "keys": ramp_keys}],
            [["c2", "duration_frames", 108], ["c2", "source_in_frame", 40], ["@total", None, 474], ["@start:c3", None, 204],
             ["@result:0:keys", None, [
                 {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                 {"frame": 48, "percent": 50, "ease": "linear", "source_frame": 76, "source_position": "36"},
                 {"frame": 96, "percent": 200, "ease": "linear", "source_frame": 136, "source_position": "96"}]]]),
        run("a hold stops on one frame for N frames, then goes on", b,
            [{"op": "add_hold", "clip": "c2", "frame": 24, "duration_frames": 12}],
            [["c2", "duration_frames", 132], ["@total", None, 498],
             ["@result:0:keys", None, [
                 {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                 {"frame": 24, "percent": 0, "ease": "linear", "source_frame": 64, "source_position": "24"},
                 {"frame": 36, "percent": 100, "ease": "linear", "source_frame": 64, "source_position": "24"}]]]),
        run("add a key: the speed there by default, the curve keeps its shape", ramp,
            [{"op": "add_speed_key", "clip": "c2", "frame": 24}],
            [["c2", "duration_frames", 108], ["@result:0:keys", None, [
                {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                {"frame": 24, "percent": 75, "ease": "linear", "source_frame": 61, "source_position": "21"},
                {"frame": 48, "percent": 50, "ease": "linear", "source_frame": 76, "source_position": "36"},
                {"frame": 96, "percent": 200, "ease": "linear", "source_frame": 136, "source_position": "96"}]]]),
        run("move a key in time and speed", ramp,
            [{"op": "move_speed_key", "clip": "c2", "frame": 48, "to_frame": 40, "percent": 40}],
            # 100 -> 40 over 40: 40 * 70 % = 28; 40 -> 200 over 56: 56 * 120 % = 67.2 -> 95.2 at 96; 95.2 + 2 d <= 120: d = 12
            [["c2", "duration_frames", 108], ["@result:0:keys", None, [
                {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                {"frame": 40, "percent": 40, "ease": "linear", "source_frame": 68, "source_position": "28"},
                {"frame": 96, "percent": 200, "ease": "linear", "source_frame": 135, "source_position": "476/5"}]]]),
        run("remove the hold's start: back to one speed, the retime goes", held,
            [{"op": "remove_speed_key", "clip": "c2", "frame": 24}],
            [["c2", "duration_frames", 120], ["c2", "retime", None]]),
        run("snap a key to the nearest beat (agent = the speed lane's snap)", mapped_ramp,
            [{"op": "snap_speed_key", "clip": "c2", "frame": 48, "grid": "beat", "map": m}],
            [["c2", "duration_frames", 107], ["@result:0:beat", None, {"kind": "beat", "index": 11, "frame": 141, "residual_ppm": 428571}],
             ["@result:0:keys", None, [
                 {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                 {"frame": 45, "percent": 50, "ease": "linear", "source_frame": 73, "source_position": "135/4"},
                 {"frame": 96, "percent": 200, "ease": "linear", "source_frame": 137, "source_position": "195/2"}]]]),
        run("trimming the end of a ramped clip keeps its keys", ramp,
            [{"op": "trim", "clip": "c2", "edge": "out", "delta": -6}],
            [["c2", "duration_frames", 102], ["@total", None, 468]]),
        run("set_retime 100 % drops the curve", ramp,
            [{"op": "set_retime", "clip": "c2", "percent": 100, "reverse": False}],
            [["c2", "retime", None], ["c2", "duration_frames", 120]]),
        refuse("a key past the clip's end is refused", ramp,
               [{"op": "remove_speed_key", "clip": "c2", "frame": 48}], "speed_curve", 0),
        refuse("trimming the start of a ramped clip would shift its keys", ramp,
               [{"op": "trim", "clip": "c2", "edge": "in", "delta": 4}], "speed_curve", 0),
        refuse("splitting a ramped clip is refused", ramp, [{"op": "split", "at_frame": 150}], "speed_curve", 0),
        refuse("the first key stays", ramp, [{"op": "remove_speed_key", "clip": "c2", "frame": 0}], "invalid_op", 0),
        refuse("a curve that ends on a hold is refused", b,
               [{"op": "set_speed_curve", "clip": "c2", "keys": [{"frame": 0, "percent": 100}, {"frame": 10, "percent": 0}]}], "invalid_op", 0),
        run("a ramp turns the clip's own sound off", ops.apply_op(b, {"op": "set_audio", "clip": "c2", "audio": "on"})[0],
            [{"op": "set_speed_curve", "clip": "c2", "keys": ramp_keys}], [["c2", "audio", "off"]]),
        refuse("a ramped clip's sound stays off", ramp, [{"op": "set_audio", "clip": "c2", "audio": "on"}], "retimed", 0),
        run("a key added on a flat speed stays (the lane's Alt+click)", b,
            [{"op": "add_speed_key", "clip": "c2", "frame": 60}],
            [["c2", "duration_frames", 120], ["@result:0:keys", None, [
                {"frame": 0, "percent": 100, "ease": "linear", "source_frame": 40, "source_position": "0"},
                {"frame": 60, "percent": 100, "ease": "linear", "source_frame": 100, "source_position": "60"}]]]),
        refuse("a still has no speed curve", b,
               [{"op": "add_speed_key", "clip": "c5", "frame": 10}], "invalid_op", 0),
    ]


def main() -> None:
    """Write speed.json in build_fixtures' format (run after a deliberate change of the speed algebra):

        python tests/backend/fixtures/timeline/speed_cases.py
    """
    import json
    import sys
    from pathlib import Path
    here = Path(__file__).resolve().parent
    sys.path.insert(0, str(here))
    import build_fixtures as bf
    b = bf.base()
    mapped = bf.ops.apply_op(b, bf.PLACE_MUSIC)[0]
    cases = speed_cases(b, mapped, bf.music_map(), bf.ops, bf.run, bf.refuse)
    states: dict[str, dict] = {}
    for case in cases:
        key = "before" if "before" in case else "state"
        text = json.dumps(case[key], sort_keys=True)
        label = next((k for k, v in states.items() if json.dumps(v, sort_keys=True) == text), None)
        if label is None:
            label = f"s{len(states) + 1}"
            states[label] = case[key]
        case[key] = label
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
    lines = ["{", ' "suite": "speed",', ' "states": {']
    lines += [f"  {dump(k)}: {dump(v)}" + ("," if i < len(states) - 1 else "") for i, (k, v) in enumerate(states.items())]
    lines += [" },", ' "cases": [']
    lines += [f"  {dump(c)}" + ("," if i < len(cases) - 1 else "") for i, c in enumerate(cases)]
    lines += [" ]", "}"]
    path = here / "speed.json"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(path.name, len(cases))


if __name__ == "__main__":
    main()
