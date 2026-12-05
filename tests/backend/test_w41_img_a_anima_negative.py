"""w41-img-a F4: Anima Turbo's fixed negative (node 14) was a leftover of one benchmark character's master graph
(``... text, watermark, long hair, ponytail, twintails, side-swept bangs``). At the default Guidance 1.0 ComfyUI skips
the unconditional pass, so it was inert; any Guidance above 1 pushed long hair, ponytails and every on-screen text away
for every character. It is now Anima's official template negative.

The pinned graph changed, so the earlier (manifest, api) pin is in workflow_pin_history.v1.json: a job persisted under
it keeps decoding (brief rule 6). Fixture: tests/backend/fixtures/anima_history/anima_snapshots_pre_f4.json, snapshots
built by build_snapshot on the base b8c5197b before this change, exactly what a job persisted then stores.
Offline: never contacts ComfyUI.
"""
from __future__ import annotations

import copy
import importlib
import importlib.util
import json

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
TARGET = "anima-turbo-create-v1"
FIXTURE = ROOT / "tests/backend/fixtures/anima_history/anima_snapshots_pre_f4.json"
OFFICIAL_NEGATIVE = "worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, sepia"
OLD_PIN = ("af497492a81939fe90eeba38e86d4d7034784ca74ee4124d5c9f50eccf5a7235",
           "ee308c511359d4ebd8c2f707a76a44de4953436845a9dbf3c75f505d0ac359b6")


@pytest.fixture(scope="module")
def adapter():
    spec = importlib.util.spec_from_file_location("w41_anima_create", GEN / "catalog_create_workflow_adapter.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.create_adapter()


def _request(**controls):
    return {"schema": "studio.image-workflow-request/1", "target_id": TARGET,
            "prompt": "1girl, long hair, ponytail, holding a sign that says OPEN", "controls": controls, "references": []}


def test_compiled_node_14_is_the_official_template_negative(adapter):
    for controls in ({}, {"cfg": 4.0, "steps": 30}):
        graph = adapter.compile(_request(**controls))
        node = graph["14"]
        assert node["class_type"] == "CLIPTextEncode" and node["inputs"]["clip"] == ["11", 0]
        assert node["inputs"]["text"] == OFFICIAL_NEGATIVE
        assert graph["16"]["inputs"]["negative"] == ["14", 0]
    tags = [t.strip() for t in OFFICIAL_NEGATIVE.split(",")]
    assert not {"long hair", "ponytail", "twintails", "side-swept bangs", "text", "watermark"} & set(tags)


def test_negative_stays_fixed_not_a_control(adapter):
    manifest, _ = adapter.load_assets(TARGET)
    assert "negative" not in {c["id"] for c in manifest["descriptor"]["controls"]}
    assert all(not s["pointer"].startswith("/14/") for s in manifest["slots"])


def _modules():
    api = load_repository_plugin_api()
    c = api._image_contract_module()
    return c, importlib.import_module(c.__package__ + ".image_workflow_contract")


def _snapshots():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["snapshots"]


@pytest.mark.parametrize("name", ["defaults", "guided"])
def test_an_anima_job_persisted_before_f4_still_decodes(name):
    c, _wf = _modules()
    snap = _snapshots()[name]
    assert (snap["capability_manifest_sha256"], snap["api_graph_sha256"]) == OLD_PIN
    assert c.validate_snapshot(copy.deepcopy(snap)) == c.canonical_bytes(snap)


def test_a_new_anima_submit_uses_the_new_pin_and_the_old_pin_is_kept():
    c, wf = _modules()
    old = _snapshots()["defaults"]
    request = {k: v for k, v in old["effective_input"]["workflow"].items() if k in ("schema", "target_id", "prompt")}
    request["controls"] = {}
    new = wf.build_snapshot(request, [], old["context_basis"], old["attach_policy"])
    _family, entry = wf.entries()[TARGET]
    assert (new["capability_manifest_sha256"], new["api_graph_sha256"]) == (entry["manifest_sha256"], entry["api_sha256"]) != OLD_PIN
    history = json.loads((GEN / "workflow_pin_history.v1.json").read_text(encoding="utf-8"))["earlier"]
    assert {"manifest_sha256": OLD_PIN[0], "api_sha256": OLD_PIN[1]} in history[TARGET]
    # The earlier pin opens nothing else: a changed prompt under it is refused.
    bad = copy.deepcopy(old)
    bad["artist_input"]["prompt"] = "something else"
    with pytest.raises(Exception) as refused:
        c.validate_snapshot(bad)
    assert type(refused.value).__name__ in ("ContractError", "KeyError", "TypeError", "AttributeError")
