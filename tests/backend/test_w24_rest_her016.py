"""Lane w24-rest HER-016: Hermes adds and removes references (Image Create strip; Box refuses like its section).

The bridge accepts add_reference {job_id, role?, slot?, surface?} and remove_reference {index, slot?, surface?}; the
continuo_image_action description lists both from the one payload table; the page's published state.references
(the strip per slot with its limit) passes the state validator. Red on 306caf0a (actions unsupported, key refused).
"""
from __future__ import annotations

import pytest

from tests.backend.test_image_bridge import BRIDGE_PATH, _load, snapshot


@pytest.fixture(scope="module")
def bridge():
    return _load("w24_rest_her016_image_bridge", BRIDGE_PATH)


JOB = "imgjob_" + "b" * 32


def test_reference_actions_are_offered_and_described(bridge):
    assert {"add_reference", "remove_reference"} <= bridge.ALLOWED_ACTIONS
    text = bridge.payload_description()
    assert "add_reference {job_id:" in text and "remove_reference {index:" in text


def test_payloads_are_canonical_and_refuse_anything_else(bridge):
    v = bridge.validate_action_payload
    assert v("add_reference", {"job_id": JOB}) == {"job_id": JOB}
    assert v("add_reference", {"job_id": JOB, "role": "identity", "slot": "references", "surface": "create"}) == \
        {"job_id": JOB, "role": "identity", "slot": "references", "surface": "create"}
    assert v("remove_reference", {"index": 2}) == {"index": 2}
    for action, bad in (("add_reference", {}), ("add_reference", {"job_id": "x"}), ("add_reference", {"job_id": JOB, "path": "C:/x.png"}),
                        ("add_reference", {"job_id": JOB, "surface": "shoot"}), ("remove_reference", {"index": 0}),
                        ("remove_reference", {"index": "1"}), ("remove_reference", {})):
        with pytest.raises(bridge.ImageBridgeValidationError):
            v(action, bad)


def test_state_references_pass_and_bad_ones_fail(bridge, tmp_path):
    good = {**snapshot(), "references": [{"surface": "create", "slot": "references", "max": 10, "roles": ["identity", "reference"],
                                         "items": [{"job_id": JOB, "role": "identity"}]}]}
    out = bridge._validate_state(good)
    assert out["references"][0]["items"][0]["job_id"] == JOB
    for bad in ({"surface": "create", "slot": "references", "max": 0, "roles": [], "items": [{"job_id": JOB, "role": "x"}]},
                {"surface": "create", "slot": "references", "max": 2, "roles": [], "items": [{"job_id": "C:/a.png", "role": "x"}]},
                {"surface": "film", "slot": "references", "max": 2, "roles": [], "items": []}):
        with pytest.raises(bridge.ImageBridgeValidationError):
            bridge._validate_state({**snapshot(), "references": [bad]})
    assert "references" not in bridge._validate_state(snapshot())
