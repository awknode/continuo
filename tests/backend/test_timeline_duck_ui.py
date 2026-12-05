"""Duck under dialogue in the Timeline (lane fs-duck): agent parity (P12).

Every op list the page-live section TlDuck pins (checks/fixtures/timeline/duck-ops/*.json: Duck,
key drag, Alt+click key, Off) applied by the backend algebra (the agent's continuo_timeline_apply
runs it) gives the document the page's fake route stored, byte for byte. The pinned Duck carries
the speech regions the route adds (routes/projects/timeline_duck_1.py); the page itself sends
auto_duck without them, and the route answers the same document for the same detector regions.
"""
from __future__ import annotations

import json

from tests.backend.helpers import load_repository_plugin_api, repository_root

PINS = repository_root() / "checks" / "fixtures" / "timeline" / "duck-ops"


def test_the_pinned_duck_op_lists_replay_to_the_documents_the_page_wrote():
    api = load_repository_plugin_api()
    module = api._timeline_module("ops")
    pins = sorted(PINS.glob("*.json"))
    assert {p.stem for p in pins} == {"duck", "key-drag", "key-add", "duck-off"}, [p.name for p in pins]
    for pin in pins:
        data = json.loads(pin.read_text(encoding="utf-8"))
        after, _results = module.apply_ops(data["before_state"], data["ops"])
        assert json.dumps(after, sort_keys=True) == json.dumps(data["after"], sort_keys=True), pin.name


def test_the_pinned_duck_is_the_verb_the_agent_lists_with_the_shown_values():
    data = json.loads((PINS / "duck.json").read_text(encoding="utf-8"))
    (op,) = data["ops"]
    assert {k: v for k, v in op.items() if k != "speech"} == {
        "op": "auto_duck", "target_role": "music", "key_role": "dialogue",
        "depth_db": 12, "attack_ms": 250, "release_ms": 600, "lookahead_ms": 260, "hold_ms": 500}
    tools = (repository_root() / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
    row = next(line for line in tools.splitlines() if '"continuo_timeline_apply"' in line)
    for verb in ("auto_duck", "set_volume_key", "remove_volume_key", "clear_volume_keys"):
        assert verb in row, verb
