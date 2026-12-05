"""Lane w19-g1fresh item 5 (catalog check): `hermes plugins validate <installed backend> --json` on a clean fresh
install fails exactly one check, "declared tools": register() registers every continuo_* tool but plugin.yaml
declares none in provides_tools (Hermes docs, developer-guide/plugins/index.md: "List every tool your register()
registers in provides_tools"). Measured: $SCR/item5/validate-fresh.json (189 undeclared tools)."""
from __future__ import annotations

import importlib.util
import re
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parents[2]
BACKEND = REPO / "backend" / "film-suite"


def _declared() -> list[str]:
    text = (BACKEND / "plugin.yaml").read_text(encoding="utf-8")
    block = re.search(r"^provides_tools:\s*\n((?:[ \t]+-[^\n]*\n?)+)", text, re.M)
    return [] if block is None else re.findall(r"-\s*[\"']?([A-Za-z0-9_]+)", block.group(1))


def _registered() -> list[str]:
    spec = importlib.util.spec_from_file_location("w19_g1fresh_catalog_plugin", BACKEND / "__init__.py",
                                                  submodule_search_locations=[str(BACKEND)])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    ctx = mock.Mock()
    module.register(ctx)
    return [call.kwargs["name"] for call in ctx.register_tool.call_args_list]


def test_provides_tools_lists_exactly_the_registered_tools():
    registered = _registered()
    assert len(registered) > 150, len(registered)
    declared = _declared()
    assert sorted(set(declared)) == sorted(declared), "duplicates in provides_tools"
    assert sorted(declared) == sorted(set(registered)), {
        "undeclared": sorted(set(registered) - set(declared))[:10], "stale": sorted(set(declared) - set(registered))[:10]}
