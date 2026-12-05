"""Lane w20-vid MOD-017: only the chosen path is computed. "Off" is off (no node of an unchosen branch in the graph sent
to the engine), and a missing optional input never breaks a local video run (MiniMax H3 Frames / References compile
with every optional role absent; no placeholder, no dangling link, no sharpening/LMS pass that nobody chose).
Reference: ComfyUI executes only the nodes reachable from an output; the pinned compile removes absent branches
structurally (h3_conditioning.compile_h3_conditioning_request) instead of feeding them empty inputs.
"""
from __future__ import annotations

import json

from tests.backend.test_h3_conditioning import FRAMES, REFS, WORKFLOWS, _links, _load, _media_for, _scalars

h3c = _load("t_w20_mod017", "h3_conditioning.py")
FR = h3c.load_h3_profile(FRAMES, WORKFLOWS)
RF = h3c.load_h3_profile(REFS, WORKFLOWS)
UNCHOSEN = ("sharpen", "lms", "latentmeansharpen", "upscal", "rife", "spectrum", "blockcache", "slaattention", "sparse", "sage")


def _compile(profile, args):
    return h3c.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=args,
                                                media=_media_for(h3c, args, profile.target_id))


def _clean(compiled):
    graph = compiled["graph"]
    for node_id, name, value in _links(graph):
        assert value[0] in graph, f"{node_id}.{name} dangles"
    text = json.dumps(graph).lower()
    assert "__studio_prompt__" not in text
    classes = {n["class_type"].lower() for n in graph.values()}
    return classes


def test_frames_without_any_optional_input_compiles_with_no_unchosen_pass():
    classes = _clean(_compile(FR, _scalars()))
    assert not [c for c in classes if any(word in c for word in UNCHOSEN)], classes


def test_references_without_any_optional_input_compiles_with_no_unchosen_pass():
    compiled = _compile(RF, _scalars())
    classes = _clean(compiled)
    assert not [c for c in classes if any(word in c for word in UNCHOSEN)], classes
    # no reference picture, clip, sound or motion guide was given: none of their loaders is sent
    assert not [n for n in compiled["graph"].values() if n["class_type"] in {"LoadImage", "LoadAudio", "LoadVideo", "VHS_LoadVideo"}]


def test_every_control_at_off_adds_no_node():
    off = _scalars(turbo=True, turbo_strength=0.8, recipe="native", sigma_shift_video=12.0, sigma_shift_audio=3.0,
                   loras=[], sparse="off", cache="none", engine="native")
    base = _compile(FR, _scalars())["graph"]
    spelled = _compile(FR, off)["graph"]
    assert set(spelled) == set(base), sorted(set(spelled) ^ set(base))
