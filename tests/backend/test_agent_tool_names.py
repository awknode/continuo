"""Lane w8-agent item 2: every tool and verb an agent is told about exists.

* Every continuo_[a-z0-9_]+ named in a ROUTE_TOOLS description (backend/film-suite/agent_tools.py),
  in a bridge tool description registered by backend/film-suite/__init__.py, or in
  docs/references/AGENT-TOOLS.md is a registered tool. Two other forms name real things too and
  are checked as strictly: a registered toolset name (continuo_image, continuo_music, ...) and a
  prefix glob "continuo_script_*", which must match at least one registered tool.
* The verb list in the continuo_timeline_apply description equals the keys of timeline/ops.py OPS
  (none missing, none extra, none twice).
* The checker itself fails on a planted fake name and on a planted or dropped verb.
"""
from __future__ import annotations

import importlib.util
import re

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

ROOT = repository_root()
NAME = re.compile(r"continuo_[a-z0-9_]+\*?")
VERBS = re.compile(r"Apply edit verbs by name[^:]*: ([a-z_, ]+)\.")


@pytest.fixture(scope="module")
def registry():
    load_repository_plugin_api()  # hermes-agent on sys.path, as the host has it
    spec = importlib.util.spec_from_file_location(
        "film_suite_tool_names_test", ROOT / "backend" / "film-suite" / "__init__.py",
        submodule_search_locations=[str(ROOT / "backend" / "film-suite")])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    seen: dict[str, dict] = {}

    class Ctx:
        def register_tool(self, **kwargs):
            assert kwargs["name"] not in seen, f"{kwargs['name']} registered twice"
            seen[kwargs["name"]] = kwargs

    module.register(Ctx())
    return seen


def texts(registry):
    """(where, text) of every description an agent or its author reads."""
    out = [(f"ROUTE_TOOLS {name}", description) for name, _method, _path, description in load_tools().ROUTE_TOOLS]
    out += [(f"registered {name}", reg["schema"]["description"]) for name, reg in registry.items() if reg["toolset"] != "continuo"]
    out.append(("docs/references/AGENT-TOOLS.md", (ROOT / "docs" / "references" / "AGENT-TOOLS.md").read_text(encoding="utf-8")))
    return out


def unknown_names(sources, registry):
    tools = set(registry)
    toolsets = {reg["toolset"] for reg in registry.values()}
    bad = []
    for where, text in sources:
        for token in NAME.findall(text):
            if token.endswith("*"):
                ok = any(name.startswith(token[:-1]) for name in tools)
            else:
                ok = token in tools or token in toolsets
            if not ok:
                bad.append((where, token))
    return bad


def verb_mismatch(description, ops):
    match = VERBS.search(description)
    assert match, "the apply description lists its verbs as 'Apply edit verbs by name, ...: a, b, c.'"
    listed = [verb.strip() for verb in match.group(1).split(",")]
    twice = sorted({verb for verb in listed if listed.count(verb) > 1})
    return sorted(set(ops) - set(listed)), sorted(set(listed) - set(ops)), twice


def ops_keys():
    api = load_repository_plugin_api()
    api.studio_core.ProjectStore._timeline_document()  # the timeline core as the routes load it
    import importlib
    return list(importlib.import_module(api.studio_core.ProjectStore._TIMELINE_PACKAGE + ".ops").OPS)


def apply_description():
    return next(d for name, _m, _p, d in load_tools().ROUTE_TOOLS if name == "continuo_timeline_apply")


def test_every_named_tool_is_registered(registry):
    sources = texts(registry)
    assert len(registry) >= 150 and len(sources) >= 150
    assert unknown_names(sources, registry) == []


def test_apply_verbs_equal_the_ops(registry):
    assert verb_mismatch(apply_description(), ops_keys()) == ([], [], [])


def test_the_checker_catches_a_planted_name(registry):
    sources = texts(registry)
    planted = [(where, text + " Then call continuo_timeline_lookx.") if where == "ROUTE_TOOLS continuo_timeline_apply" else (where, text)
               for where, text in sources]
    assert unknown_names(planted, registry) == [("ROUTE_TOOLS continuo_timeline_apply", "continuo_timeline_lookx")]
    assert unknown_names([("x", "the continuo_nothing_* verbs")], registry) == [("x", "continuo_nothing_*")]


def test_the_checker_catches_a_planted_or_dropped_verb():
    description, keys = apply_description(), ops_keys()
    assert verb_mismatch(description.replace(": append, ", ": append, wobble, ", 1), keys) == ([], ["wobble"], [])
    assert verb_mismatch(description.replace(" split,", "", 1), keys) == (["split"], [], [])
    assert verb_mismatch(description.replace(": append, ", ": append, append, ", 1), keys) == ([], [], ["append"])
