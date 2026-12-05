"""Lane p14-sam item 2 (HER-051): continuo_music_action names the payload of every action, from the validator's table.

Found live: Hermes sent seek {"time": ...} and got "seek payload is invalid": the schema named no payload.  The keys
are derived by CALLING the validator (a payload built from the description must be accepted; dropping a required
key, or adding a foreign one, must be refused), so a validator key that drifts from the description turns this red.
"""
from __future__ import annotations

import importlib.util
import re
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("p14_sam_music_bridge", BRIDGE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _tool_row():
    """The continuo_music_action row as Hermes registers it (backend/film-suite/__init__.py)."""
    sys.path.insert(0, str(ROOT / "backend"))
    try:
        spec = importlib.util.spec_from_file_location("p14_sam_film_suite", ROOT / "backend" / "film-suite" / "__init__.py",
                                                      submodule_search_locations=[str(ROOT / "backend" / "film-suite")])
        module = importlib.util.module_from_spec(spec)
        sys.modules["p14_sam_film_suite"] = module
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(ROOT / "backend"))
    for rows in (value for value in vars(module).values() if isinstance(value, (list, tuple))):
        for row in rows:
            if isinstance(row, tuple) and row and row[0] == "continuo_music_action":
                return row
    raise AssertionError("no continuo_music_action row")


def _described(description: str) -> dict[str, dict[str, str]]:
    """action -> {key: value text} with '?' kept on optional keys, parsed from the text Hermes reads."""
    out = {}
    for action, body in re.findall(r"(\w+) \{([^{}]*)\}", description):
        out[action] = dict(part.split(": ", 1) for part in body.split(", ")) if body else {}
    return out


def _sample(value: str):
    if value.startswith("seconds"):
        return 1.0 if value == "seconds" else 2.0
    if value == "bool":
        return True
    if value.startswith("list"):
        return []
    match = re.match(r"(-?\d+)(?:-|\.\.)\d+", value)
    if match:
        return int(match.group(1)) if int(match.group(1)) != -1000 else 5.0
    choice = value.split(" (")[0].split("|")[0]
    return int(choice) if re.fullmatch(r"-?\d+", choice) else choice


@pytest.fixture(scope="module")
def bridge():
    return _bridge()


@pytest.fixture(scope="module")
def described():
    row = _tool_row()
    text = row[1]
    assert row[2]["payload"].get("description") and row[2]["payload"]["description"] in text
    return _described(text.split("Payload per action", 1)[1] if "Payload per action" in text else "")


def test_every_action_is_described(bridge, described):
    with_payload = {a for a in bridge._ALLOWED_ACTIONS if a in described}
    row = _tool_row()
    none_line = row[1].rsplit("No payload ({}): ", 1)[-1].rstrip(".").split(", ")
    assert with_payload | set(none_line) == set(bridge._ALLOWED_ACTIONS)
    assert not with_payload & set(none_line)


def _check_against_description(bridge, described):
    validate = bridge._validate_action_payload
    for action in sorted(bridge._ALLOWED_ACTIONS):
        keys = described.get(action, {})
        full = {key.rstrip("?"): _sample(value) for key, value in keys.items()}
        if action == "set_selection":
            full = {"start": 1.0, "end": 2.0}
        assert validate(action, dict(full)) is not None, action
        with pytest.raises(bridge.MusicBridgeValidationError):
            validate(action, {**full, "zz_foreign": 1})
        for key in keys:
            reduced = {k: v for k, v in full.items() if k != key.rstrip("?")}
            if key.endswith("?"):
                if reduced or action != "set_layers":
                    validate(action, reduced)
            else:
                with pytest.raises(bridge.MusicBridgeValidationError, match=re.escape(f"{action} {{")):
                    validate(action, reduced)


def test_the_validator_accepts_exactly_the_described_keys(bridge, described):
    _check_against_description(bridge, described)


def test_the_refusal_names_the_expected_keys(bridge):
    with pytest.raises(bridge.MusicBridgeValidationError) as caught:
        bridge._validate_action_payload("seek", {"time": 3.0})
    assert str(caught.value) == "seek payload is invalid: seek {position: seconds}"
    with pytest.raises(bridge.MusicBridgeValidationError, match=r"set_meter payload is invalid: set_meter \{beats_per_bar: 1-32\}"):
        bridge._validate_action_payload("set_meter", {"beats_per_bar": 0})


def test_a_validator_key_mutant_turns_red(described, tmp_path):
    """The validator's seek body wants {"time"} while the description still says position: the check goes red."""
    source = BRIDGE.read_text(encoding="utf-8")
    mutant = source.replace('if set(payload) != {"position"}:', 'if set(payload) != {"time"}:', 1)
    assert mutant != source
    path = tmp_path / "music_bridge.py"
    path.write_text(mutant, encoding="utf-8")
    # w47-q3: the bridge loads its one shared helper beside it (studio_core/win_io.py), as in the installed dashboard.
    (tmp_path / "studio_core").mkdir()
    (tmp_path / "studio_core" / "win_io.py").write_bytes((BRIDGE.parent / "studio_core" / "win_io.py").read_bytes())
    spec = importlib.util.spec_from_file_location("p14_sam_music_bridge_mutant", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with pytest.raises(module.MusicBridgeValidationError, match="seek payload is invalid"):
        _check_against_description(module, described)
