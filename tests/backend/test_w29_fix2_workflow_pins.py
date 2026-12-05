"""Lane w29-fix2 W29F-P0 (owner's pre-install openprobe on integrate-b 97a7a88c refused Install 134): four live
persisted P-H3-Image jobs (published, one failed; e.g. the ferry picture) no longer decoded. w28 commit 5c1ab792 (IMG-219)
changed workflows/p-h3-image-lora-t2i-v1/manifest.json (defaults 16:9 / 2 MP), so image_workflow_contract.validate_snapshot
rebuilt the stored snapshot with today's manifest and refused it ('workflow-snapshot-mismatch').

Required (reference: Lightroom / Resolve open a catalog or project made by an older version and keep every picture): a
job persisted under an earlier pin of the same workflow keeps decoding, reading and exporting; it is checked against its
own recorded pin and by structure; a new submit still uses the current manifest. Red on 97a7a88c, green on HEAD.

Fixture tests/backend/fixtures/p_h3_image_history/p_h3_image_snapshots_pre_img219.json: snapshots built by build_snapshot on
9c4bd3db (= 5c1ab792^), exactly what a job persisted then stores.
"""
from __future__ import annotations

import copy
import importlib
import json

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

ROOT = repository_root()
FIXTURE = ROOT / "tests/backend/fixtures/p_h3_image_history/p_h3_image_snapshots_pre_img219.json"
CATALOG = "backend/film-suite/dashboard/generation/model_catalog.v1.json"
HISTORY = ROOT / "backend/film-suite/dashboard/generation/workflow_pin_history.v1.json"


def _modules():
    api = load_repository_plugin_api()
    c = api._image_contract_module()
    return c, importlib.import_module(c.__package__ + ".image_workflow_contract")


def _snapshots():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["snapshots"]


@pytest.mark.parametrize("name", ["defaults", "seeded"])
def test_a_p_h3_image_job_persisted_before_img219_still_decodes(name):
    c, _wf = _modules()
    snap = _snapshots()[name]
    assert snap["capability_manifest_sha256"] == "868b0ae07bacd3486e29e9318e9b3f65f80a98c5b740c1041f76ae191d4b843d"
    assert c.validate_snapshot(copy.deepcopy(snap)) == c.canonical_bytes(snap)


def test_the_job_store_decodes_such_a_job_row():
    c, _wf = _modules()
    snap = _snapshots()["defaults"]
    # image_job_store._decode_job_row -> validate_job -> validate_snapshot; the stored hash is of these exact bytes.
    raw = c.validate_snapshot(copy.deepcopy(snap))
    assert raw == c.canonical_bytes(snap)


def test_a_new_submit_still_uses_the_current_manifest():
    c, wf = _modules()
    old = _snapshots()["defaults"]
    request = {k: v for k, v in old["effective_input"]["workflow"].items() if k in ("schema", "target_id", "prompt")}
    request["controls"] = {}
    new = wf.build_snapshot(request, [], old["context_basis"], old["attach_policy"])
    family, entry = wf.entries()["p-h3-image-lora-t2i-v1"]
    assert new["capability_manifest_sha256"] == entry["manifest_sha256"] != old["capability_manifest_sha256"]
    assert (new["artist_input"]["width"], new["artist_input"]["height"]) == (3872, 2176) != (2912, 2912)  # today's 16:9 8 MP default (w39-p2-size)


def test_an_earlier_pin_does_not_open_the_door_to_anything():
    c, _wf = _modules()
    base = _snapshots()["seeded"]
    bad = []
    pin = copy.deepcopy(base); pin["capability_manifest_sha256"] = "0" * 64; bad.append(pin)       # an unknown pin
    other = copy.deepcopy(base); other["target_id"] = "qwen-image-2.1-create-pe-v3-v2"; bad.append(other)
    prompt = copy.deepcopy(base); prompt["artist_input"]["prompt"] = "something else"; bad.append(prompt)
    size = copy.deepcopy(base); size["artist_input"]["width"] = 2913; bad.append(size)
    shape = copy.deepcopy(base); shape["effective_input"]["workflow"]["controls"] = []; bad.append(shape)
    for snap in bad:
        with pytest.raises(Exception) as refused:  # build_snapshot refuses a malformed request as before
            c.validate_snapshot(snap)
        assert type(refused.value).__name__ in ("ContractError", "KeyError", "TypeError", "AttributeError")
    # the current pin with a changed field is still refused exactly as before (no loosening for current jobs)
    _c, wf = _modules()
    request = {"schema": "studio.image-workflow-request/1", "target_id": "p-h3-image-lora-t2i-v1", "prompt": "x", "controls": {}}
    now = wf.build_snapshot(request, [], base["context_basis"], base["attach_policy"])
    now["artist_input"]["seed"] = 99
    with pytest.raises(Exception) as refused:  # the contract module may load twice (plugin api + package): match by name
        c.validate_snapshot(now)
    assert type(refused.value).__name__ == "ContractError" and str(refused.value) == "workflow-snapshot-mismatch"


SNAPSHOT = ROOT / "tests" / "backend" / "fixtures" / "workflow_pin_snapshot.v1.json"


def _snapshot() -> dict:
    return json.loads(SNAPSHOT.read_text(encoding="utf-8"))


def _catalog_pairs() -> set:
    """Every (target, manifest, api) the committed catalogs held (snapshot) plus the catalog as it is now."""
    pairs = {tuple(p) for p in _snapshot()["catalog_pairs"]}
    for family in json.loads((ROOT / CATALOG).read_text(encoding="utf-8")).get("families", []):
        for variant in family.get("variants", []):
            w = variant.get("workflow") or {}
            target = (w.get("descriptor") or {}).get("target_id")
            if target:
                pairs.add((target, w.get("manifest_sha256"), w.get("api_sha256")))
    return pairs


def test_every_earlier_workflow_pin_is_kept():
    """Generic guard: every (manifest_sha256, api_sha256) a workflow target had in an earlier committed catalog is in
    workflow_pin_history.v1.json, so a job persisted under any earlier version of any workflow manifest keeps decoding.
    The earlier catalogs are a committed snapshot (fixtures/workflow_pin_snapshot.v1.json), so this holds in any history.
    A lane that changes a manifest pin without adding the old pair here goes red."""
    history = json.loads(HISTORY.read_text(encoding="utf-8"))["earlier"]
    kept = {t: {(p["manifest_sha256"], p["api_sha256"]) for p in pins} for t, pins in history.items()}
    _c, wf = _modules()
    current = {t: (e["manifest_sha256"], e["api_sha256"]) for t, (_f, e) in wf.entries().items()}
    missing = [(target, m[:12]) for target, m, a in sorted(_catalog_pairs())
               if (m, a) != current.get(target) and (m, a) not in kept.get(target, set())]
    assert not missing, missing


def test_the_pre_img219_manifest_bytes_are_the_recorded_pin():
    """The earlier pin names real bytes: the manifest before IMG-219 (sha256 in the snapshot) is the pin the fixture jobs carry."""
    assert _snapshot()["pre_img219_manifest_sha256"] == _snapshots()["defaults"]["capability_manifest_sha256"]
    history = json.loads(HISTORY.read_text(encoding="utf-8"))["earlier"]["p-h3-image-lora-t2i-v1"]
    assert any(p["manifest_sha256"] == _snapshot()["pre_img219_manifest_sha256"] for p in history)
