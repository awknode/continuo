"""Lane w41-audio: what the product sends to the music and voice models (F9, F10, F17/F26, F18, F20).

Offline: the pinned graphs and manifests in workflows/.  Nothing contacts ComfyUI.
"""
from __future__ import annotations

import importlib.util
import sys

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()


def _load(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def mt():
    return _load("w41_music_targets", "backend/film-suite/dashboard/music_gen/targets.py")


def _text(graph):
    return next(n for n in graph.values() if n["class_type"] == "CLIPTextEncode" and n["inputs"]["text"])["inputs"]["text"]


F1 = {"instrument": "Acoustic Guitar", "timbre": "Warm, Woody", "fx": "High Reverb", "key": "D minor", "bpm": 100, "bars": 4}


# ---- F9: Foundation-1 Dry drops FX; BPM stays free with the trained range as a fact --------------------------------

def test_f9_dry_loop_leaves_the_fx_words_out(mt):
    target = mt.load_target("foundation1-loop-v1")
    dry = _text(mt.compile_graph(target, "loop", {**F1, "wet": "Dry"}))
    assert dry == "Acoustic Guitar, Warm, Woody, Dry, D minor, 4 Bars, 100 BPM"
    wet = _text(mt.compile_graph(target, "loop", {**F1, "wet": "Wet"}))
    assert wet == "Acoustic Guitar, Warm, Woody, Wet, High Reverb, D minor, 4 Bars, 100 BPM"


def test_f9_dry_keybed_leaves_the_fx_words_out(mt):
    target = mt.load_target("foundation1-loop-v1")
    values = {"keybed": True, "instrument": "Grand Piano", "timbre": "Warm", "fx": "Low Reverb", "wet": "Dry", "notes": "C4 C#4 D4 D#4 E4 F4"}
    text = _text(mt.compile_graph(target, "keybed", values))
    assert "Low Reverb" not in text and text.startswith("Keybed, Sequence, Timbre Profile, Grand Piano, Warm, Dry, Chromatic Chunk")


def test_f9_bpm_stays_free_over_its_whole_range_and_carries_the_trained_range(mt):
    target = mt.load_target("foundation1-loop-v1")
    bpm = next(c for c in mt.public_target(target["manifest"])["controls"] if c["id"] == "bpm")
    assert (bpm["min"], bpm["max"], bpm["trained_min"], bpm["trained_max"]) == (40, 200, 100, 150)
    for value in (40, 90, 151, 200):  # no clamp: the value the artist chose reaches the model
        assert _text(mt.compile_graph(target, "loop", {**F1, "wet": "Wet", "bpm": value})).endswith(f"{value} BPM")
    bars = next(c for c in mt.public_target(target["manifest"])["controls"] if c["id"] == "bars")
    assert bars["trained_seconds"] == 20.0
    # The manifest stays the pinned one: the facts are added for the page and the agent, never written into the pin.
    assert all("trained_min" not in c and "trained_seconds" not in c for c in target["manifest"]["controls"])


@pytest.mark.parametrize("values, expected", [
    ({"bpm": 100, "bars": 4, "wet": "Wet"}, []),
    ({"bpm": 150, "bars": 8, "wet": "Wet"}, []),
    ({"bpm": 96, "bars": 8, "wet": "Wet"}, ["bpm_untrained"]),  # 8 bars at 96 BPM = 20.0 s: the length is trained, the BPM not
    ({"bpm": 151, "bars": 4, "wet": "Wet"}, ["bpm_untrained"]),
    ({"bpm": 99, "bars": 4, "wet": "Wet"}, ["bpm_untrained"]),
    ({"bpm": 95, "bars": 8, "wet": "Wet"}, ["bpm_untrained", "length_untrained"]),
    ({"bpm": 120, "bars": 4, "wet": "Dry"}, ["fx_left_out"]),
])
def test_f9_the_take_carries_a_warning_for_untrained_values(mt, values, expected):
    target = mt.load_target("foundation1-loop-v1")
    warnings = mt.take_warnings(target, "loop", {**F1, **values})
    assert [w["code"] for w in warnings] == expected
    for w in warnings:
        assert w["message"] and len(w["message"]) <= 160
    if "length_untrained" in expected:
        assert "20.2 s" in next(w["message"] for w in warnings if w["code"] == "length_untrained")


def test_f9_dry_without_fx_words_warns_nothing(mt):
    target = mt.load_target("foundation1-loop-v1")
    assert mt.take_warnings(target, "loop", {**F1, "fx": "", "wet": "Dry"}) == []
    assert mt.take_warnings(mt.load_target("sa3-small-music-v1"), "main", {"prompt": "Calm piano", "length": 30, "bpm": 96}) == []


# ---- F10: Foundation-1 keybed label and length from the notes chosen -----------------------------------------------

KEYBED = {"keybed": True, "instrument": "Grand Piano", "timbre": "Warm, Gritty", "fx": "Low Reverb", "wet": "Wet"}


def _keybed_numbers(graph):
    return (graph["10"]["inputs"]["seconds_total"], graph["5"]["inputs"]["seconds"], graph["11"]["inputs"]["duration"])


def test_f10_six_rising_semitones_keep_the_authors_chunk_byte_for_byte(mt):
    """The author's six-note chunk sends what the pin always sent: Chromatic Chunk, 20 / 20.05 / 19.25 s."""
    target = mt.load_target("foundation1-loop-v1")
    graph = mt.compile_graph(target, "keybed", {**KEYBED, "notes": "C4 C#4 D4 D#4 E4 F4"})
    assert _keybed_numbers(graph) == (20.0, 20.05, 19.25)
    assert _text(graph) == ("Keybed, Sequence, Timbre Profile, Grand Piano, Warm, Gritty, Wet, Low Reverb, Chromatic Chunk, "
                            "Note Sequence, C5, C#5, D5, D#5, E5, F5")
    assert mt.expected_seconds(target, "keybed", {**KEYBED, "notes": "C4 C#4 D4 D#4 E4 F4"}) == 19.25
    assert mt.take_warnings(target, "keybed", {**KEYBED, "notes": "B3 C4 Db4 D4 Eb4 E4"}) == []  # flats and an octave step count


@pytest.mark.parametrize("notes, seconds, total", [
    ("C4 E4 G4", 9.5, 10.0),                      # 3 notes: 3 x 3.0 + 2 x 0.25
    ("C4", 3.0, 3.0),
    ("C4 C#4 D4 D#4 E4 F4 F#4", 22.5, 23.0),      # seven semitones: not the six-note chunk
    ("F4 E4 D#4 D4 C#4 C4", 19.25, 20.0),         # six falling semitones: not the author's rising chunk
])
def test_f10_other_selections_send_the_plain_note_list_and_their_own_length(mt, notes, seconds, total):
    target = mt.load_target("foundation1-loop-v1")
    graph = mt.compile_graph(target, "keybed", {**KEYBED, "notes": notes})
    text = _text(graph)
    assert "Chromatic Chunk" not in text and ", Note Sequence, " in text
    assert _keybed_numbers(graph) == (total, round(total + 0.05, 6), seconds)
    assert mt.expected_seconds(target, "keybed", {**KEYBED, "notes": notes}) == seconds
    assert [w["code"] for w in mt.take_warnings(target, "keybed", {**KEYBED, "notes": notes})] == ["keybed_untrained"]


def test_f10_bad_notes_still_refuse(mt):
    target = mt.load_target("foundation1-loop-v1")
    for notes in ("C4 X9", "", " ".join(["C4"] * 17)):
        with pytest.raises(mt.MusicTargetError) as err:
            mt.compile_graph(target, "keybed", {**KEYBED, "notes": notes})
        assert err.value.code == "notes_invalid"


def _base_pins(target_id):
    """(manifest_sha256, api_sha256) of every graph file of target_id at the w41 base commit b8c5197b (committed
    snapshot fixtures/workflow_pin_snapshot.v1.json, so this holds in any history)."""
    import json
    doc = json.loads((ROOT / "tests/backend/fixtures/workflow_pin_snapshot.v1.json").read_text(encoding="utf-8"))
    return {tuple(p) for p in doc["base_pins"][target_id]}


def _history(target_id):
    import json
    doc = json.loads((ROOT / "backend/film-suite/dashboard/generation/workflow_pin_history.v1.json").read_text(encoding="utf-8"))
    return {(p["manifest_sha256"], p["api_sha256"]) for p in doc["earlier"].get(target_id, [])}


def test_f10_the_base_foundation1_pin_is_kept_in_the_pin_history():
    assert _base_pins("foundation1-loop-v1") <= _history("foundation1-loop-v1")


# ---- F17 / F26: OmniVoice clone voice traits (instruct) and the description refusal ---------------------------------

@pytest.fixture(scope="module")
def vt():
    return _load("w41_voice_targets", "backend/film-suite/dashboard/voice/targets.py")


CLONE = dict(text="Na, endlich.", reference="a.wav [temp]", words="The tide turns.")
# The closed vocabulary of upstream omnivoice 0.2.1 utils/voice_design.py (_INSTRUCT_CATEGORIES), read from disk.
UPSTREAM = {
    "trait_gender": {"male", "female"},
    "trait_age": {"child", "teenager", "young adult", "middle-aged", "elderly"},
    "trait_pitch": {"very low pitch", "low pitch", "moderate pitch", "high pitch", "very high pitch"},
    "trait_style": {"whisper"},
    "trait_accent": {"american accent", "british accent", "australian accent", "chinese accent", "canadian accent", "indian accent",
                     "korean accent", "portuguese accent", "russian accent", "japanese accent"},
    "trait_dialect": {"河南话", "陕西话", "四川话", "贵州话", "云南话", "桂林话", "济南话", "石家庄话", "甘肃话", "宁夏话", "青岛话", "东北话"},
}


def test_f17_empty_traits_give_the_byte_identical_graph(vt):
    """All traits empty = the graph the base sent (same compile fingerprint as b8c5197b, S/base-clone-fp.txt)."""
    import hashlib
    import json
    graph = vt.compile_graph(vt.load_target("omnivoice-clone-v1"), values={"seed": 7}, **CLONE)
    assert graph["2"]["inputs"]["instruct"] == ""
    assert hashlib.sha256(json.dumps(graph, sort_keys=True).encode()).hexdigest() == "b801ada7242037c565adbae759c91a1b855dfe352b758573662f18699276cb34"
    explicit = vt.compile_graph(vt.load_target("omnivoice-clone-v1"), values={"seed": 7, **{k: "" for k in UPSTREAM}}, **CLONE)
    assert explicit == graph


def test_f17_the_clone_offers_the_full_closed_vocabulary(vt):
    public = vt.public_target(vt.load_target("omnivoice-clone-v1")["manifest"])
    traits = {c["id"]: c for c in public["controls"] if c["id"].startswith("trait_")}
    assert {k: set(c["options"]) - {""} for k, c in traits.items()} == UPSTREAM
    assert all(c["kind"] == "choice" and c["default"] == "" and c["options"][0] == "" for c in traits.values())
    # The design target is unchanged: its description is the free instruct text.
    assert not any(c["id"].startswith("trait_") for c in vt.load_target("omnivoice-design-v1")["manifest"]["controls"])


def test_f17_chosen_traits_reach_instruct_in_the_models_own_form(vt):
    target = vt.load_target("omnivoice-clone-v1")
    graph = vt.compile_graph(target, values={"trait_gender": "female", "trait_style": "whisper", "trait_accent": "british accent"}, **CLONE)
    assert graph["2"]["inputs"]["instruct"] == "female, whisper, british accent"
    graph = vt.compile_graph(target, values={"trait_age": "elderly", "trait_dialect": "四川话"}, **CLONE)
    assert graph["2"]["inputs"]["instruct"] == "elderly，四川话"  # full-width comma with a dialect, as the model writes Chinese
    with pytest.raises(vt.VoiceTargetError, match="Accent and Dialect"):
        vt.compile_graph(target, values={"trait_accent": "british accent", "trait_dialect": "四川话"}, **CLONE)
    with pytest.raises(vt.VoiceTargetError, match="Style has no value"):
        vt.compile_graph(target, values={"trait_style": "shout"}, **CLONE)


def test_f17_a_choice_control_must_point_at_a_text_input_and_only_choices_share_one(vt):
    import copy
    import hashlib
    import json
    target = vt.load_target("omnivoice-clone-v1")
    data = json.dumps(target["graph"]).encode()
    for change in ("seed_on_instruct", "choice_on_number"):
        manifest = copy.deepcopy(target["manifest"])
        manifest["api_sha256"] = hashlib.sha256(data).hexdigest()
        if change == "seed_on_instruct":
            manifest["parameters"]["seed"] = {"pointer": "/2/inputs/instruct"}
        else:
            manifest["parameters"]["trait_style"] = {"pointer": "/2/inputs/steps"}
        with pytest.raises(vt.VoiceTargetError):
            vt.validate(manifest, target["graph"], data)


def test_f17_the_base_clone_pin_is_kept_in_the_pin_history():
    assert _base_pins("omnivoice-clone-v1") <= _history("omnivoice-clone-v1")


def test_f26_the_description_refusal_lists_the_whole_vocabulary():
    runner = _load("w41_voice_runner", "backend/film-suite/dashboard/voice/runner.py")
    text = runner.DESCRIPTION_WORDS_REASON
    for words in UPSTREAM.values():
        for word in words:
            assert word.replace(" accent", "") in text, word
    for category in ("gender", "age", "pitch", "style (whisper)", "English accent", "Chinese dialect"):
        assert category in text
    assert len(runner.DESCRIPTION_WORDS_SHORT) <= 300 and "whisper" in runner.DESCRIPTION_WORDS_SHORT and "dialect" in runner.DESCRIPTION_WORDS_SHORT


# ---- F18: SA3 solo stem (TrackType: Instrument); key marked as a hint ---------------------------------------------

def _sa3_text(mt, **values):
    graph = mt.compile_graph(mt.load_target("sa3-small-music-v1"), "main", {"prompt": "Solo cello, slow and warm", "length": 20, "bpm": 72, **values})
    return _text(graph)


def test_f18_default_prefix_is_unchanged(mt):
    assert _sa3_text(mt) == "TrackType: Music, VocalType: Instrumental, Solo cello, slow and warm. BPM: 72."
    assert _sa3_text(mt, track_type="Music", key="D minor") == "TrackType: Music, VocalType: Instrumental, Solo cello, slow and warm, D minor. BPM: 72."


def test_f18_instrument_sends_the_official_stem_prefix(mt):
    assert _sa3_text(mt, track_type="Instrument") == "TrackType: Instrument, Solo cello, slow and warm. BPM: 72."
    assert _sa3_text(mt, track_type="Instrument", key="A minor") == "TrackType: Instrument, Solo cello, slow and warm, A minor. BPM: 72."
    with pytest.raises(mt.MusicTargetError) as err:
        _sa3_text(mt, track_type="Vocals")
    assert err.value.code == "choice_unknown"


def test_f18_the_key_keeps_working_and_is_marked_a_hint(mt):
    public = mt.public_target(mt.load_target("sa3-small-music-v1")["manifest"])
    key = next(c for c in public["controls"] if c["id"] == "key")
    track = next(c for c in public["controls"] if c["id"] == "track_type")
    assert "does not always follow" in key["hint"] and key["options"][0] == ""
    assert (track["default"], track["options"]) == ("Music", ["Music", "Instrument"])


def test_f18_the_base_sa3_pin_is_kept_in_the_pin_history():
    assert _base_pins("sa3-small-music-v1") <= _history("sa3-small-music-v1")


# ---- F20: YuE2 instrumental (empty lyrics) ------------------------------------------------------------------------

YUE = {"prompt": "instrumental, folk, acoustic guitar, fiddle, calm, 96 BPM"}


def test_f20_empty_lyrics_are_accepted_and_reach_both_graphs_empty(mt):
    target = mt.load_target("yue2-song-v1")
    notes = mt.compile_graph(target, "notes", {**YUE, "lyrics": ""})
    abc = next(n for n in notes.values() if n["class_type"] == "YuE2GenerateABC")["inputs"]
    assert abc["lyrics"] == "" and abc["style"] == YUE["prompt"] and abc["mode"] == "full"
    song = mt.compile_graph(target, "song", {**YUE, "notes": "X:1\nK:G\nV:Ins\nGABc|"})
    music = next(n for n in song.values() if n["class_type"] == "YuE2GenerateMusic")["inputs"]
    assert music["lyrics"] == "" and music["abc"].endswith("GABc|")
    assert [w["code"] for w in mt.take_warnings(target, "song", {**YUE, "lyrics": " "})] == ["instrumental"]
    assert mt.take_warnings(target, "song", {**YUE, "lyrics": "[Verse]\nThe tide turns"}) == []


def test_f20_a_style_is_still_required(mt):
    target = mt.load_target("yue2-song-v1")
    for lyrics in ("", "[Verse]\nThe tide turns"):
        with pytest.raises(mt.MusicTargetError) as err:
            mt.compile_graph(target, "notes", {"prompt": " ", "lyrics": lyrics})
        assert err.value.code == "text_required"
    lyr = next(c for c in mt.public_target(target["manifest"])["controls"] if c["id"] == "lyrics")
    assert not lyr.get("required")


def test_f20_the_base_yue2_pin_is_kept_in_the_pin_history():
    assert _base_pins("yue2-song-v1") <= _history("yue2-song-v1")
