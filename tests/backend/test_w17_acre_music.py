"""Lane w17-acre item 2: Foundation-1 keybed octave (AUD-072, charta audio decision 12) and the YuE2 Length trim
(AUD-068, decision 13).  Offline: the pinned graphs and manifests in workflows/; nothing contacts ComfyUI.

Reference for the trim: the SA3 graph already cuts with native TrimAudioDuration (start 0, duration = Length); YuE2
does the same before the -6 dB node.  Reference for the octave: W-16 mus pyin measurement (-1199 cents per note).
"""
from __future__ import annotations

import importlib.util
import sys

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()


@pytest.fixture(scope="module")
def mt():
    spec = importlib.util.spec_from_file_location("music_targets_w17_acre", ROOT / "backend/film-suite/dashboard/music_gen/targets.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["music_targets_w17_acre"] = module
    spec.loader.exec_module(module)
    return module


def _prompt(graph):
    return next(n for n in graph.values() if n["class_type"] == "CLIPTextEncode" and n["inputs"]["text"])["inputs"]["text"]


def test_keybed_notes_are_written_one_octave_up(mt):
    """C4 D4 E4 F4 G4 asked -> the Keybeds model is prompted C5 D5 E5 F5 G5, so it sounds C4..G4."""
    target = mt.load_target("foundation1-loop-v1")
    values = {"keybed": True, "instrument": "Grand Piano", "timbre": "Warm", "fx": "Low Reverb", "wet": "Wet", "notes": "C4 D4 E4 F4 G4"}
    text = _prompt(mt.compile_graph(target, "keybed", values))
    # w41-audio F10: five whole tones are not the author's six-semitone chunk, so the label is the plain Note Sequence.
    assert text.endswith(", Wet, Low Reverb, Note Sequence, C5, D5, E5, F5, G5") and "Chromatic Chunk" not in text
    assert mt.compile_graph(target, "keybed", {**values, "notes": "F#3 Bb2 C8"}) and \
        _prompt(mt.compile_graph(target, "keybed", {**values, "notes": "F#3 Bb2"})).endswith("Note Sequence, F#4, Bb3")
    assert mt.KEYBED_OCTAVE_OFFSET == 1 and mt.keybed_prompt_note("C4") == "C5"
    # The stored recipe names what the model was asked (the prompt) next to the notes the artist wrote (values).
    recipe = mt.recipe(target, "keybed", values)
    assert recipe["values"]["notes"] == "C4 D4 E4 F4 G4" and recipe["prompt"].endswith("C5, D5, E5, F5, G5")


def test_keybed_loop_prompt_unchanged(mt):
    """The octave offset is a Keybeds fact only: the Samples loop prompt carries no note names."""
    target = mt.load_target("foundation1-loop-v1")
    text = _prompt(mt.compile_graph(target, "loop", {"instrument": "Acoustic Guitar", "key": "D minor", "bpm": 100, "bars": 4}))
    assert text == "Acoustic Guitar, Wet, D minor, 4 Bars, 100 BPM"


def _trim(graph):
    trims = [(k, n) for k, n in graph.items() if n["class_type"] == "TrimAudioDuration"]
    assert len(trims) == 1
    return trims[0]


def test_yue2_length_trims_the_song_natively(mt):
    """Length 30 -> TrimAudioDuration(start 0, 30 s) between the decoder and the -6 dB node; no fade node."""
    target = mt.load_target("yue2-song-v1")
    values = {"prompt": "folk, female vocal", "lyrics": "[verse]\nThe tide turns", "notes": "X:1\nK:Dm\nDEFG|", "length": 30}
    graph = mt.compile_graph(target, "song", values)
    trim_id, trim = _trim(graph)
    assert trim["inputs"]["duration"] == 30.0 and trim["inputs"]["start_index"] == 0.0
    assert graph[trim["inputs"]["audio"][0]]["class_type"] == "VAEDecodeAudio"
    gain = graph["13"]
    assert gain["class_type"] == "AudioAdjustVolume" and gain["inputs"]["volume"] == -6 and gain["inputs"]["audio"] == [trim_id, 0]
    assert not any("Fade" in n["class_type"] for n in graph.values())
    assert mt.expected_seconds(target, "song", values) == 30.0
    music = next(n for n in graph.values() if n["class_type"] == "YuE2GenerateMusic")["inputs"]
    assert music["max_duration"] == 360.0


def test_yue2_length_longer_than_max_raises_the_limit(mt):
    target = mt.load_target("yue2-song-v1")
    values = {"prompt": "folk", "lyrics": "la", "notes": "X:1", "length": 400, "max_length": 120.0}
    graph = mt.compile_graph(target, "song", values)
    assert _trim(graph)[1]["inputs"]["duration"] == 400.0
    assert next(n for n in graph.values() if n["class_type"] == "YuE2GenerateMusic")["inputs"]["max_duration"] == 400.0


def test_yue2_without_length_keeps_the_model_length(mt):
    target = mt.load_target("yue2-song-v1")
    values = {"prompt": "folk", "lyrics": "la", "notes": "X:1", "max_length": 90.0}
    graph = mt.compile_graph(target, "song", values)
    assert _trim(graph)[1]["inputs"]["duration"] == 90.0  # the limit the song never exceeds: nothing is cut
    assert mt.expected_seconds(target, "song", values) is None


def test_yue2_length_whole_seconds_only(mt):
    target = mt.load_target("yue2-song-v1")
    with pytest.raises(mt.MusicTargetError) as err:
        mt.compile_graph(target, "song", {"prompt": "folk", "lyrics": "la", "notes": "X:1", "length": 30.5})
    assert err.value.code == "length_whole_seconds"
    with pytest.raises(mt.MusicTargetError) as err:
        mt.compile_graph(target, "song", {"prompt": "folk", "lyrics": "la", "notes": "X:1", "length": -1})
    assert err.value.code == "out_of_range"


def test_yue2_notes_stage_ignores_length(mt):
    """The notes stage writes text only; Length belongs to the song."""
    target = mt.load_target("yue2-song-v1")
    graph = mt.compile_graph(target, "notes", {"prompt": "folk", "lyrics": "la", "length": 30})
    assert not any(n["class_type"] == "TrimAudioDuration" for n in graph.values())
