"""w22-dlv item 4 (BCK-215): the catalog README, its disclosures and the tool texts tell the truth.

Base 042e516f (independent judge review, 06.11.): the README named FILM_SUITE_COMFY_URL although the generation client
is fixed to http://127.0.0.1:8188; README and continuo_timeline_export said exports/ while Deliver writes into the
project's output folder; BUILD-INFO.json counted 546 files of a 547-file tree (the desktop bundle was not counted).
"""
from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path

from tests.backend.helpers import repository_root
from tests.backend.test_agent_route_tools import load_tools

ROOT = repository_root()


def test_readme_and_disclosures_name_the_fixed_comfy_origin_and_the_output_folder():
    readme = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    disclosures = (ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8")
    # w39-p2-tester item 4: the address is configurable now; both texts name the variable, the probe order and that
    # nothing but this machine is asked without it (was: "FILM_SUITE_COMFY_URL" absent, "8188 (fixed:").
    comfy = json.loads(disclosures)["external_parts"]["ComfyUI"]
    for text in (readme, comfy):
        assert "FILM_SUITE_COMFY_URL" in text and "http://127.0.0.1:8188" in text and "http://127.0.0.1:8000" in text
    assert "(fixed:" not in comfy and "this machine only" in comfy and "no credentials, path or query" in comfy
    assert "`exports/`" not in readme and "project's output folder" in readme
    state = " ".join(json.loads(disclosures)["state_locations"])
    assert "output/" in state


def test_every_comfy_caller_uses_the_one_configured_origin():
    # w39-p2-tester item 4: every client reads generation/comfy_endpoint.py (the one place that reads
    # FILM_SUITE_COMFY_URL); Deliver's frame interpolation asks _endpoint.comfy_origin() on every call.
    dash = ROOT / "backend" / "film-suite" / "dashboard"
    text = (dash / "timeline_export" / "rife_comfy.py").read_text(encoding="utf-8")
    assert "FILM_SUITE_COMFY_URL" not in text and "_endpoint.comfy_origin() + path" in text
    readers = sorted(p.relative_to(dash).as_posix() for p in dash.rglob("*.py") if "FILM_SUITE_COMFY_URL" in p.read_text(encoding="utf-8"))
    # comfy_endpoint reads it; the client and the registry name it only in their docstrings / messages.
    assert readers == ["generation/comfy_endpoint.py", "generation/comfyui_client.py", "generation/registry.py"]
    reads = [p for p in readers if "environ" in (dash / p).read_text(encoding="utf-8").split("FILM_SUITE_COMFY_URL")[0][-200:]]
    assert reads == []  # the endpoint reads it through URL_ENV, never a literal environ lookup elsewhere


def test_the_export_tool_names_the_output_folder():
    rows = {name: desc for name, _m, _p, desc in load_tools().ROUTE_TOOLS}
    text = rows["continuo_timeline_export"]
    assert "exports/timeline" not in text and "project's output folder" in text


def test_build_info_counts_every_file_of_the_tree():
    spec = importlib.util.spec_from_file_location("build_catalog_w22", ROOT / "scripts" / "build-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    source = (ROOT / "scripts" / "build-catalog.py").read_text(encoding="utf-8")
    # The count is the final tree, asserted, never a hand-kept list plus a constant.
    assert '"files": len(files) + 2' not in source and "count_tree" in source
    tree = Path(os.environ.get("TMPDIR", ".")) / "w22-dlv-count-tree"
    (tree / "a" / "b").mkdir(parents=True, exist_ok=True)
    for rel in ("x.txt", "a/y.txt", "a/b/z.txt"):
        (tree / rel).write_text("x", encoding="utf-8")
    assert module.count_tree(tree) == 3
