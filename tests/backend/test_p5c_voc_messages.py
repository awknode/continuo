"""Lane p5c-voc: backend texts a person (or Hermes, who repeats them to the artist) reads say Video and Continuo.

Charter Video VID-054 (the page is "Video", never "Shoot"), charter Frame decision 7 (the product is "Continuo"),
rows FRM-001 / HER-029 (no "FLUX 3", model-neutral facts). Ids, route paths and agent TOOL NAMES stay
(``continuo_use_in_shoot``, ``continuo_chain_shoot`` are an API); their DESCRIPTIONS say Video.
Docstrings and comments are not texts; every other string literal of the message files is.
"""
from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root

BACKEND = Path(repository_root()) / "backend" / "film-suite"
FORBIDDEN = re.compile(r"\bShoot\b|Film Suite|\bFLUX 3\b|\bFlux 3\b")

# Files whose every non-docstring string literal reaches a person: refusals, errors, labels, file metadata.
# A model keeps its name (maintainer review): the catalog display name of the FLUX model is a fact, not the product name.
MODEL_NAMES = {("dashboard/generation/registry.py", "FLUX 3")}

MESSAGE_FILES = [
    "dashboard/routes/shared/responses_1.py",
    "dashboard/routes/shared/events_1.py",
    "dashboard/routes/generation/lifecycle_1.py",
    "dashboard/routes/generation/bootstrap_1.py",
    "dashboard/routes/image/edit_1.py",
    "dashboard/generation/paid/flux3_provider.py",  # Changed by w20-cat: moved into generation/paid/
    "dashboard/generation/image_import.py",
    "dashboard/generation/image_export.py",
    "dashboard/generation/registry.py",
    "dashboard/generation/legacy_plugin_migration.py",
]


def _docstring_ids(tree: ast.AST) -> set[int]:
    ids: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:
            first = node.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                ids.add(id(first.value))
    return ids


def _texts(rel: str) -> list[tuple[int, str]]:
    tree = ast.parse((BACKEND / rel).read_text(encoding="utf-8"))
    skip = _docstring_ids(tree)
    out = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, (str, bytes)) and id(node) not in skip:
            text = node.value if isinstance(node.value, str) else node.value.decode("latin-1")
            out.append((node.lineno, text))
    return out


def _tool_rows(rel: str, table: str, name_at: int, text_at: int) -> dict[str, str]:
    tree = ast.parse((BACKEND / rel).read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
        if any(isinstance(t, ast.Name) and t.id == table for t in targets) and node.value is not None:
            rows = {}
            for row in node.value.elts:
                name = ast.literal_eval(row.elts[name_at])
                parts = row.elts[text_at]
                rows[name] = ast.literal_eval(parts)
            return rows
    raise AssertionError(f"{table} not found in {rel}")


@pytest.mark.parametrize("rel", MESSAGE_FILES)
def test_message_files_say_video_and_continuo(rel):
    hits = [(line, text) for line, text in _texts(rel) if FORBIDDEN.search(text) and (rel, text) not in MODEL_NAMES]
    assert hits == [], f"{rel}: {hits}"


def test_route_tool_descriptions_say_video():
    rows = _tool_rows("agent_tools.py", "ROUTE_TOOLS", 0, 3)
    assert len(rows) > 100
    hits = {name: text for name, text in rows.items() if FORBIDDEN.search(text)}
    assert hits == {}
    # The API stays: the names are unchanged, their descriptions name the Video page.
    assert "continuo_use_in_shoot" in rows and "continuo_chain_shoot" in rows
    assert "Video" in rows["continuo_use_in_shoot"] and "Video" in rows["continuo_chain_shoot"]
    assert "Video page" in rows["continuo_project_state"]


def test_suite_bridge_tool_descriptions_say_continuo():
    rows = _tool_rows("__init__.py", "_SUITE_TOOLS", 0, 1)
    assert set(rows) == {"continuo_suite_state", "continuo_suite_action"}
    hits = {name: text for name, text in rows.items() if FORBIDDEN.search(text)}
    assert hits == {}
    assert all(text.startswith(("Read the Continuo frame", "Act on the Continuo frame")) for text in rows.values())


def test_provider_reply_is_model_neutral():
    ns: dict = {"json": __import__("json"), "Any": object}
    src = (BACKEND / "dashboard/routes/shared/responses_1.py").read_text(encoding="utf-8")
    exec(compile(src.replace("from __future__ import annotations", ""), "responses_1.py", "exec"), ns)
    assert ns["_response"]("not json") == {"error": "The provider returned an unreadable response."}
    assert ns["_response"]("[1]") == {"error": "The provider returned an invalid response."}
