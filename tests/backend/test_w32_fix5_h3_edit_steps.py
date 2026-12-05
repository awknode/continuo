"""w32-fix5 item 0 (P1 IMG-216b): P-H3-Image Edit gets Steps, and the Image Edit contract gets a pin history.

workflows/p-h3-image-lora-edit-v1/manifest.json is two things at once: the catalog edit workflow (workflow-submit, target
p-h3-image-lora-edit-v1) and the pinned graph of the Suite's crop edit (/image/edit, image_edit_contract PH3_TARGET_ID
p-h3-image-lora-crop-edit-v1, pin 9077fa79). The edit contract had no pin history, so a manifest change orphaned every
stored edit job. Now both read workflow_pin_history.v1.json: a job stored under an earlier pin keeps decoding, polling and
re-running under ITS pin; a new job carries the current pin. Reference: Lightroom / Resolve open a catalog or project made
by an older version and keep every picture (the create workflows' mechanism, w29-fix2 W29F-P0).

Fixture tests/backend/fixtures/p_h3_edit_history/p_h3_edit_snapshots_pin_9077fa79.json: snapshots built on cc633713 (the pin
before Steps), exactly what a job persisted then stores. Offline: never contacts ComfyUI.
"""
from __future__ import annotations

import asyncio
import copy
import importlib
import json
import re

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_w24_h3img_edit import PH3Engine

ROOT = repository_root()
FIXTURE = ROOT / "tests/backend/fixtures/p_h3_edit_history/p_h3_edit_snapshots_pin_9077fa79.json"
OLD = ("9077fa79fa7f03e7fbd565e3e38b136ed84da849fd53545f5289479d52e28c90", "6753056a8d63ac6b249e1001a883ab462b2c8f8aa842d62d1ecc93fc730446d8")
CARD = "1.0, 0.984753, 0.967905, 0.951688, 0.925372, 0.881923, 0.810083, 0.528718, 0.0"
CROP = "p-h3-image-lora-crop-edit-v1"
EDIT = "p-h3-image-lora-edit-v1"
REF = "filmsuite-ref-" + "a" * 32 + ".png [temp]"


@pytest.fixture(scope="module")
def mods():
    api = load_repository_plugin_api()
    c = api._image_contract_module()
    e = api._edit_contract_module()
    wf = importlib.import_module(c.__package__ + ".image_workflow_contract")
    k, _cls = api._edit_family_adapter(CROP)
    return api, c, e, wf, k


def _snap(name):
    return copy.deepcopy(json.loads(FIXTURE.read_text(encoding="utf-8"))["snapshots"][name])


def _sigmas(graph):
    return next(n for n in graph.values() if n["class_type"] == "ManualSigmas")["inputs"]["sigmas"]


# ---- the manifest: Steps like P-H3 Create (4-16, default 8), a slot on ManualSigmas, a new pin

def test_the_edit_manifest_offers_steps_like_create(mods):
    _api, _c, e, wf, _k = mods
    family, entry = wf.entries()[EDIT]
    steps = next((c for c in entry["descriptor"]["controls"] if c["id"] == "steps"), None)
    assert steps == {"default": 8, "id": "steps", "kind": "integer", "label": "Steps", "max": 16, "min": 4, "step": 1}
    manifest = json.loads((ROOT / "workflows" / EDIT / "manifest.json").read_text(encoding="utf-8"))
    slot = next(s for s in manifest["slots"] if s["id"] == "steps")
    assert (slot["class_type"], slot["pointer"]) == ("ManualSigmas", "/19/inputs/sigmas")
    assert manifest["descriptor"] == entry["descriptor"]
    assert entry["manifest_sha256"] != OLD[0]
    # Changed by w48-os2c: the graph changed once since, only its LoadImage name (a neutral input.png placeholder; the
    # Suite sets the real input per job). The pair before that change stays accepted in the pin history.
    assert entry["api_sha256"] != OLD[1]
    graph = json.loads((ROOT / "workflows" / EDIT / "workflow-api.json").read_text(encoding="utf-8"))
    assert [n["inputs"]["image"] for n in graph.values() if n["class_type"] == "LoadImage"] == ["input.png"]
    earlier = json.loads((ROOT / "backend/film-suite/dashboard/generation/workflow_pin_history.v1.json").read_text(encoding="utf-8"))["earlier"]
    assert {"api_sha256": OLD[1], "manifest_sha256": OLD[0]} in earlier[EDIT]
    assert e.EDIT_TARGETS[CROP]["capability_manifest_sha256"] == entry["manifest_sha256"]
    assert e.EDIT_TARGETS[CROP]["api_graph_sha256"] == entry["api_sha256"]


def test_steps_reaches_the_sampler_of_a_new_workflow_edit(mods):
    _api, _c, _e, wf, _k = mods
    adapter = wf.compiler(EDIT)
    req = {"schema": "studio.image-workflow-request/1", "target_id": EDIT, "prompt": "Make the boat red.", "references": [{"image": REF, "role": "target"}]}
    assert _sigmas(adapter.compile({**req, "controls": {}})) == CARD  # default 8 = today's graph, byte for byte
    values = [float(v) for v in _sigmas(adapter.compile({**req, "controls": {"steps": 12}})).split(", ")]
    assert len(values) == 13 and values[0] == 1.0 and values[-1] == 0.0
    for bad in (3, 17, 8.0):
        with pytest.raises(Exception):
            adapter.compile({**req, "controls": {"steps": bad}})


def test_a_new_workflow_edit_job_carries_the_new_pin_and_its_steps(mods):
    _api, c, _e, wf, _k = mods
    old = _snap("workflow_edit")
    request = {k: v for k, v in old["effective_input"]["workflow"].items() if k in ("schema", "target_id", "prompt")}
    request["controls"] = {"seed": 7, "steps": 12}
    new = wf.build_snapshot(request, old["effective_input"]["owned_references"], old["context_basis"], old["attach_policy"])
    assert new["capability_manifest_sha256"] == wf.entries()[EDIT][1]["manifest_sha256"] != OLD[0]
    assert new["effective_input"]["workflow"]["controls"]["steps"] == 12
    assert c.validate_snapshot(copy.deepcopy(new)) == c.canonical_bytes(new)


def test_a_workflow_edit_job_stored_under_9077fa79_still_decodes(mods):
    _api, c, _e, _wf, _k = mods
    snap = _snap("workflow_edit")
    assert (snap["capability_manifest_sha256"], snap["api_graph_sha256"]) == OLD
    assert "steps" not in snap["effective_input"]["workflow"]["controls"]
    assert c.validate_snapshot(copy.deepcopy(snap)) == c.canonical_bytes(snap)


# ---- the crop edit (/image/edit): the edit contract's own pin history

def test_a_crop_edit_job_stored_under_9077fa79_still_decodes(mods):
    _api, c, _e, _wf, _k = mods
    snap = _snap("crop_edit")
    assert (snap["target_id"], snap["capability_manifest_sha256"], snap["api_graph_sha256"]) == (CROP, *OLD)
    assert c.validate_snapshot(copy.deepcopy(snap)) == c.canonical_bytes(snap)


def test_a_new_crop_edit_job_carries_the_new_pin(mods):
    _api, c, e, _wf, _k = mods
    old = _snap("crop_edit")
    new = e.build_edit_snapshot(old["effective_input"]["edit"], CROP, old["context_basis"], old["attach_policy"], 4321)
    assert new["capability_manifest_sha256"] == e.EDIT_TARGETS[CROP]["capability_manifest_sha256"] != OLD[0]
    # Changed by w48-os2c: the graph pin moved too (LoadImage placeholder name only, see above).
    assert new["api_graph_sha256"] == e.EDIT_TARGETS[CROP]["api_graph_sha256"] != OLD[1]
    pins = ("capability_manifest_sha256", "api_graph_sha256")
    assert {k: v for k, v in new.items() if k not in pins} == {k: v for k, v in old.items() if k not in pins}
    assert c.validate_snapshot(copy.deepcopy(new)) == c.canonical_bytes(new)


def test_an_earlier_edit_pin_opens_nothing_else(mods):
    _api, c, _e, _wf, _k = mods
    base = _snap("crop_edit")
    bad = []
    pin = copy.deepcopy(base); pin["capability_manifest_sha256"] = "0" * 64; bad.append(pin)
    graph = copy.deepcopy(base); graph["api_graph_sha256"] = "1" * 64; bad.append(graph)
    steps = copy.deepcopy(base); steps["effective_input"]["steps"] = 12; bad.append(steps)
    prompt = copy.deepcopy(base); prompt["artist_input"]["prompt"] = "something else"; bad.append(prompt)
    other = copy.deepcopy(base); other["target_id"] = "flux2-klein-9b-kv-edit-v1"; bad.append(other)
    for snap in bad:
        with pytest.raises(Exception) as refused:
            c.validate_snapshot(snap)
        assert type(refused.value).__name__ == "ContractError"


def test_an_old_crop_edit_job_polls_and_re_runs_under_its_own_pin(mods):
    api, c, _e, _wf, k = mods
    snap = _snap("crop_edit")
    digest = c.sha256(c.validate_snapshot(copy.deepcopy(snap)))
    engine = PH3Engine()
    adapter = k.PH3ImageEditAdapter(engine, submit_client_id="filmsuite-image-preview", preview_method="latent2rgb", kj_preview=True)
    job_id, client = "imgjob_" + "e" * 32, "imgop_" + "f" * 32
    outcome = asyncio.run(adapter.submit(image_producer_job_id=job_id, request_snapshot=snap, client_request_id=client, request_snapshot_sha256=digest))
    assert outcome.kind == "accepted"
    sent = engine.submits[-1]
    assert _sigmas(sent["graph"]) == CARD  # the re-run renders exactly what the stored job asked for
    studio = sent["extra_data"]["studio"]
    assert (studio["capability_manifest_sha256"], studio["api_graph_sha256"]) == OLD  # the job's own pin, so its evidence matches the row
    identity = {"provider_id": "local-comfyui", "image_producer_job_id": job_id, "client_request_id": client, "target_id": CROP,
                "request_snapshot_sha256": digest, "capability_manifest_sha256": OLD[0], "api_graph_sha256": OLD[1]}
    ready = asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=identity))
    assert ready.kind == "ready", ready
    unknown = dict(identity, capability_manifest_sha256="0" * 64)
    with pytest.raises(Exception):
        asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=unknown))


def test_every_earlier_edit_contract_pin_is_kept(mods):
    """Every (capability, graph) pair an Image Edit target had in a committed image_edit_contract.py since the edit pin
    history began (cc633713, run 193) is current or in workflow_pin_history.v1.json under that target id. The earlier
    contracts are a committed snapshot (fixtures/workflow_pin_snapshot.v1.json edit_pairs), so this holds in any history.
    A lane that changes an edit pin without it goes red. Earlier changes (the Klein pins before cc633713) predate the
    history: those jobs were already refused before this lane and are an owner question, not silently reopened here."""
    _api, _c, e, _wf, _k = mods
    snapshot = json.loads((ROOT / "tests" / "backend" / "fixtures" / "workflow_pin_snapshot.v1.json").read_text(encoding="utf-8"))
    current = {t: (v["capability_manifest_sha256"], v["api_graph_sha256"]) for t, v in e.EDIT_TARGETS.items()}
    missing = [(target, cap[:12]) for target, cap, graph in snapshot["edit_pairs"]
               if target in current and (cap, graph) != current[target] and (cap, graph) not in e.earlier_edit_pins(target)]
    assert not missing, missing
