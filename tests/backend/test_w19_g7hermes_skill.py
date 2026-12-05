"""Lane w19-g7hermes item 1 (HER-063): the plugin ships a Continuo skill.

Reference: Hermes plugin guide "Bundle skills" (ctx.register_skill, loaded as <plugin>:<name>).
* register(ctx) registers the skill "continuo" with an existing SKILL.md.
* Every continuo_* name (or prefix glob continuo_xxx_*) the skill names is a registered tool.
* Every registered tool is reached by one row of its intent table (exact name or glob), so a new
  tool family can never be missing from the routing table.
* The four rules are in the text: read suite state first, the budget rule, the receipt rule,
  and a narrow trigger.
"""
from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

ROOT = repository_root()
NAME = re.compile(r"continuo_[a-z0-9_]+\*?")


@pytest.fixture(scope="module")
def registered():
    load_repository_plugin_api()
    spec = importlib.util.spec_from_file_location(
        "film_suite_w19_skill_test", ROOT / "backend" / "film-suite" / "__init__.py",
        submodule_search_locations=[str(ROOT / "backend" / "film-suite")])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    tools: dict[str, dict] = {}
    skills: dict[str, dict] = {}

    class Ctx:
        def register_tool(self, **kwargs):
            tools[kwargs["name"]] = kwargs

        def register_skill(self, name, path, description="", frontmatter=None):
            assert name not in skills, f"skill {name} registered twice"
            skills[name] = {"path": Path(path), "description": description}

    module.register(Ctx())
    return tools, skills


def _skill_text(registered) -> str:
    _tools, skills = registered
    assert "continuo" in skills, f"no continuo skill registered: {sorted(skills)}"
    path = skills["continuo"]["path"]
    assert path.is_file() and path.name == "SKILL.md", path
    assert path.resolve().is_relative_to((ROOT / "backend" / "film-suite" / "skills").resolve())
    return path.read_text(encoding="utf-8")


def _table_rows(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.startswith("|") and "continuo_" in line]


def test_skill_is_registered_with_description(registered):
    _skill_text(registered)
    description = registered[1]["continuo"]["description"]
    assert description.startswith("Use when") and len(description) <= 120, description


def test_every_named_tool_exists(registered):
    tools = set(registered[0])
    bad = []
    for token in NAME.findall(_skill_text(registered)):
        if token.endswith("*"):
            if not any(name.startswith(token[:-1]) for name in tools):
                bad.append(token)
        elif token not in tools:
            bad.append(token)
    assert not bad, f"the skill names tools that do not exist: {bad}"


def test_every_registered_tool_has_a_route(registered):
    tools = set(registered[0])
    rows = _table_rows(_skill_text(registered))
    assert 8 <= len(rows) <= 40, f"one line per intent, not per tool: {len(rows)} rows"
    tokens = {token for row in rows for token in NAME.findall(row)}
    globs = [token[:-1] for token in tokens if token.endswith("*")]
    missing = sorted(name for name in tools if name not in tokens and not any(name.startswith(g) for g in globs))
    assert not missing, f"tools no intent row reaches: {missing}"


def test_rules_are_stated(registered):
    text = _skill_text(registered)
    front = text.split("---", 2)[1]
    assert re.search(r"^name: continuo$", front, re.M)
    assert re.search(r"Continuo", front)
    assert "continuo_suite_state" in text.split("## ", 2)[1], "the first section must say: read suite state first"
    assert re.search(r"read once, change once, check once", text, re.I)
    assert re.search(r"never (?:report|say|claim)[^.\n]*done[^.\n]*receipt", text, re.I)


def test_skill_ships_with_the_install(tmp_path):
    """The installer copies explicit baseline sources only: a refresh must list SKILL.md beside __init__.py."""
    spec = importlib.util.spec_from_file_location("w19_verify_baseline", ROOT / "scripts" / "verify-baseline.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    current = ROOT / "docs" / "references" / "baseline.json"
    target = tmp_path / "baseline.json"
    target.write_bytes(current.read_bytes())
    refreshed = module.refresh_baseline(repository_root=ROOT, baseline_path=target)
    entry = refreshed["sources"].get("skill_continuo")
    assert entry == {
        "repository_path": "backend/film-suite/skills/continuo/SKILL.md",
        "live_path_relative_to_hermes_home": "plugins/film-suite/skills/continuo/SKILL.md",
        "sha256": entry and entry.get("sha256"),
    } and len(entry["sha256"]) == 64, entry


def test_checker_catches_a_planted_name(registered, tmp_path):
    tools = set(registered[0])
    planted = _skill_text(registered) + "\n| ghost | continuo_ghost_tool |\n"
    assert any(t not in tools and not t.endswith("*") for t in NAME.findall(planted))
