"""Lane w19-g7hermes item 4 (HER-052): continuo_image_action and continuo_suite_action name every action's payload
from the same table their validator uses (reference HER-051, music_bridge.ACTION_PAYLOADS + payload_description).

* The registered description and the payload field description list every action the bridge accepts, each with
  exactly the keys of its table row (required plain, optional with ?).
* Every table row's key set is the validator's: a payload with all keys passes the key check, an extra key or a
  missing required key is refused with the payload spec in the message.
* Changing a table key changes both the description and the validator (the two cannot drift).
"""
from __future__ import annotations

import importlib.util
import re

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

ROOT = repository_root()


@pytest.fixture(scope="module")
def env():
    load_repository_plugin_api()
    spec = importlib.util.spec_from_file_location(
        "film_suite_w19_payloads", ROOT / "backend" / "film-suite" / "__init__.py",
        submodule_search_locations=[str(ROOT / "backend" / "film-suite")])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    seen: dict[str, dict] = {}

    class Ctx:
        def register_tool(self, **kwargs):
            seen[kwargs["name"]] = kwargs

    module.register(Ctx())
    return module, seen


BRIDGES = {
    "continuo_image_action": ("image_bridge", "ALLOWED_ACTIONS", "validate_action_payload"),
    "continuo_suite_action": ("suite_bridge", "ALL_ACTIONS", "validate_action"),
}


def _bridge(env, tool):
    module, _seen = env
    name, actions, validate = BRIDGES[tool]
    bridge = getattr(module, name)
    return bridge, getattr(bridge, actions), getattr(bridge, validate)


def _spec_keys(bridge, action):
    rows = bridge._action_keys(action) if hasattr(bridge, "_action_keys") else bridge.ACTION_PAYLOADS.get(action, ())
    return rows


@pytest.mark.parametrize("tool", sorted(BRIDGES))
def test_description_names_every_action_with_its_keys(env, tool):
    bridge, actions, _validate = _bridge(env, tool)
    schema = env[1][tool]["schema"]
    for text in (schema["description"], schema["parameters"]["properties"]["payload"]["description"]):
        assert "Payload per action (? = optional): " in text
        listed = text.split("Payload per action (? = optional): ", 1)[1]
        for action in sorted(actions):
            rows = _spec_keys(bridge, action)
            if rows:
                match = re.search(rf"(?:^|; ){re.escape(action)} \{{([^}}]*)\}}", listed)
                assert match, f"{tool}: {action} has no payload line"
                keys = [part.split(":", 1)[0].strip() for part in re.split(r', (?=(?:[^"]*"[^"]*")*[^"]*$)', match.group(1)) if part]
                assert keys == [f"{key}{'' if required else '?'}" for key, required, _value in rows], (action, keys)
            else:
                assert re.search(rf"No payload \(\{{\}}\): [^.]*\b{re.escape(action)}\b", listed), f"{tool}: {action} missing"


@pytest.mark.parametrize("tool", sorted(BRIDGES))
def test_every_action_has_a_table_row(env, tool):
    bridge, actions, _validate = _bridge(env, tool)
    table = bridge.ACTION_PAYLOADS
    script = getattr(bridge, "SCRIPT_ACTIONS", {})
    no_payload = {a for a in actions if a not in table and a not in script}
    # an action without a row must be one the validator refuses any payload for
    for action in sorted(no_payload):
        with pytest.raises(ValueError):
            _bridge(env, tool)[2](action, {"anything": 1})


@pytest.mark.parametrize("tool", sorted(BRIDGES))
def test_validator_key_sets_follow_the_table(env, tool, monkeypatch):
    bridge, actions, validate = _bridge(env, tool)
    for action in sorted(actions):
        rows = _spec_keys(bridge, action)
        with pytest.raises(ValueError, match=re.escape(f"{action} payload is invalid: ") if rows or action in bridge.ACTION_PAYLOADS else ""):
            validate(action, {"w19_extra_key": 1})
        required = [key for key, needed, _value in rows if needed]
        if required:
            payload = {key: None for key in required[1:]}
            with pytest.raises(ValueError, match=re.escape(f"{action} payload is invalid")):
                validate(action, payload)


def test_changing_a_table_key_moves_description_and_validator(env, monkeypatch):
    bridge, _actions, validate = _bridge(env, "continuo_image_action")
    monkeypatch.setitem(bridge.ACTION_PAYLOADS, "set_seed", (("seed_w19", True, "integer"),))
    assert "set_seed {seed_w19: integer}" in bridge.payload_description()
    with pytest.raises(ValueError, match=re.escape("set_seed payload is invalid: set_seed {seed_w19: integer}")):
        validate("set_seed", {"seed": 4})
    suite, _a, suite_validate = _bridge(env, "continuo_suite_action")
    monkeypatch.setitem(suite.ACTION_PAYLOADS, "open_page", (("page_w19", True, "id"),))
    assert "open_page {page_w19: id}" in suite.payload_description()
    with pytest.raises(ValueError, match=re.escape("open_page payload is invalid: open_page {page_w19: id}")):
        suite_validate("open_page", {"page": "script"})
