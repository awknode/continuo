"""w27-rows item 6 (P1 CUT-043): a Voice take placed with "Add to cut" ducks the music in the same revision.

Owner's evidence (installed c3f40aef, Sample film 9): a take placed on the dialogue track at frame 48 left the music at
its level (no volume_keys); only the next timeline op (move a3 +1) re-ducked it (-12 dB keys). _voice_to_cut wrote the
timeline without _timeline_reduck, unlike /projects/timeline/audio/add and /projects/timeline/apply. Reference:
Premiere Essential Sound auto-ducking keys the music under dialogue whenever dialogue lands (p12-cutb, CUT-043).
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from tests.backend.test_voice_routes import FFMPEG, FFPROBE, _cast, _ff, api, env  # noqa: F401 - shared fixture


def _inject_speech(env, path: Path, regions: list[list[int]]) -> None:
    """The speech detector's own cache record for this file (what Silero VAD writes), as in test_p12_cutb_ducking."""
    speech = env.api._timeline_module("speech")
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    cache = env.api.state_root(Path(env.tmp) / "la" / "hermes") / "speech"
    cache.mkdir(parents=True, exist_ok=True)
    (cache / f"{sha}.json").write_text(json.dumps({"sha256": sha, "detector": speech.DETECTOR, "regions": regions}), encoding="utf-8")


def test_add_to_cut_ducks_the_music_under_the_take_in_the_same_revision(env):
    song = env.folder / "pad.wav"
    _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=48000:d=10", "-af", "volume=-12dB", "-ac", "2", "-c:a", "pcm_s24le", str(song))
    placed = env.call("continuo_timeline_audio_add", project_ref=env.ref, paths=[str(song)],
                      place={"expected_revision": 0, "role": "music", "at_frame": 0})
    assert placed["ok"] and placed["data"]["placed"]["revision"] == 1, placed
    line, _fisher = _cast(env)
    env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1)
    env.settle()
    take = env.call("continuo_voice_takes", project_ref=env.ref)["data"]["takes"][0]
    _inject_speech(env, Path(env.jobs.get_job(take["studio_job_id"]).published_path), [[100, 1400]])
    out = env.call("continuo_voice_take_to_cut", project_ref=env.ref, studio_job_id=take["studio_job_id"], expected_revision=1, at_frame=48)
    assert out["ok"] and out["data"]["revision"] == 2, out  # one write: the take and its duck are one undo step
    assert out["data"].get("ducking") and "notice" not in out["data"]["ducking"], out["data"]
    tracks = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]["timelines"][0]["tracks"]
    music = next(t for t in tracks if t["kind"] == "audio" and t["role"] == "music")
    keys = music["items"][0].get("volume_keys") or []
    assert keys and all(k["auto"] for k in keys) and min(k["gain_db"] for k in keys) <= -6.0, keys
