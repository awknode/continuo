"""w27-catalog: the published catalog tree carries infrastructure only, none of the artist's LoRAs or presets.

Artist's decision: styles and LoRAs (other than the speed LoRAs our offered workflows load) are local, private
material; nothing of ours lands in the repository or in recommendations; a user's own LoRAs show in the LoRA browser.
``scripts/build-catalog.py`` (the tree judges install) drops every builder option (LoRA, style, scene, shot, outfit,
and the characters w25-fresh2 already removed), their thumbnails, the mascot palette sentence, the key aliases and the
renderer's English names for those labels; it fails the build if any LoRA file name, preset text or thumbnail is left.
The public source carries the same empty catalog; the presets live in the maintainer's private overlay
(CONTINUO_PRIVATE_OVERLAY), which the repository-side checks below read when it is set.
"""
from __future__ import annotations

import gzip
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

import pytest

from tests.backend.helpers import private_builder_catalog_or_skip, private_builder_dir

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
REPO_CATALOG = ROOT / "backend" / "film-suite" / "dashboard" / "image_builder" / "krea2-builder-catalog.v1.json"
TREE_CATALOG = Path("dashboard") / "image_builder" / "krea2-builder-catalog.v1.json"
# The speed / edit LoRAs the offered workflows load themselves (infrastructure, they stay).
WORKFLOW_LORAS = ("p-h3-image_lora_bf16", "minimax_h3_turbo_v4_step600_ema_pruned_comfyui", "p_qwen_image_2.1_8step_v0.1",
                  "krea2_general_edit_v2", "krea2_identity_edit_v2")
# LoRAs of the artist named outside the builder catalog: none in the public tree.
OTHER_PRIVATE_LORAS: tuple[str, ...] = ()  # the maintainer's own LoRA names live in the private guard


def _repo_options() -> list[dict]:
    return json.loads(REPO_CATALOG.read_text(encoding="utf-8"))["options"]


def _private_options() -> list[dict]:
    return private_builder_catalog_or_skip()[0]["options"]


def _private_lora_names() -> list[str]:
    names = set(OTHER_PRIVATE_LORAS)
    for option in (_private_options() if private_builder_dir() else []):
        if option["axis"] == "lora" and option.get("file"):
            base = option["file"].replace("\\", "/").split("/")[-1]
            names |= {base, base.rsplit(".", 1)[0]}
    return sorted(names, key=len, reverse=True)


def _tree_text(tree: Path):
    for path in sorted(p for p in tree.rglob("*") if p.is_file()):
        data = path.read_bytes()
        if path.suffix == ".gz":
            data = gzip.decompress(data)
        yield path.relative_to(tree).as_posix(), data.decode("latin-1")


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("w27catalog") / "catalog"
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)}
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def test_repository_carries_no_presets():
    catalog = json.loads(REPO_CATALOG.read_text(encoding="utf-8"))
    assert catalog["options"] == [] and catalog["axes"] == []
    assert not catalog.get("palette") and not catalog.get("key_aliases")
    assert not (REPO_CATALOG.parent / "thumbs").exists()


def test_private_overlay_keeps_the_artists_presets():
    options = _private_options()
    folder = private_builder_dir()
    counts = {}
    for option in options:
        counts[option["axis"]] = counts.get(option["axis"], 0) + 1
    assert counts["lora"] >= 17 and counts["style"] >= 24 and counts["scene"] >= 25 and counts["shot"] >= 17
    assert all((folder / o["thumb"]).is_file() for o in options if o.get("thumb"))


def test_tree_builder_catalog_has_no_option_thumb_palette_or_alias(tree):
    catalog = json.loads((tree / TREE_CATALOG).read_text(encoding="utf-8"))
    assert catalog["options"] == []
    assert catalog["axes"] == []  # empty axes are hidden: no row without a tile
    assert not catalog.get("palette") and not catalog.get("key_aliases")
    assert not (tree / TREE_CATALOG.parent / "thumbs").exists()
    assert not [p for p in tree.rglob("*") if p.is_file() and "image_builder/thumbs" in p.as_posix()]
    info = json.loads((tree / "BUILD-INFO.json").read_text(encoding="utf-8"))
    removed = info["builder_options_removed"]
    for axis in ("character", "lora", "style", "scene", "shot", "outfit"):
        assert removed[axis] == sum(1 for o in _repo_options() if o["axis"] == axis), axis  # 0: nothing to strip


def test_tree_names_no_private_lora_and_keeps_workflow_loras(tree):
    names = _private_lora_names()
    rx = re.compile("|".join(re.escape(n) for n in names), re.IGNORECASE) if names else None
    hits = [f"{rel}: {m.group(0)}" for rel, text in _tree_text(tree) for m in [rx.search(text) if rx else None] if m]
    assert hits == [], "\n".join(hits[:40])
    workflows = "\n".join(text for rel, text in _tree_text(tree) if rel.startswith("dashboard/workflows/"))
    for name in WORKFLOW_LORAS:
        assert name in workflows, name


def test_tree_carries_no_preset_text(tree):
    texts = sorted({o["text"].strip()[:48] for o in _private_options() if len((o.get("text") or "").strip()) >= 24})
    assert len(texts) > 60
    hits = [f"{rel}: {t}" for rel, body in _tree_text(tree) for t in texts if t in body]
    assert hits == [], "\n".join(hits[:40])


def test_tree_bundle_has_no_preset_names_or_defaults(tree):
    bundle = (tree / "desktop" / "plugin.js").read_text(encoding="utf-8")
    assert not re.search(r"\b(?:var|const|let)\s+IMAGE_\w*_EN\s*=", bundle)  # w48-os5: no label table in the renderer
    m = re.search(r"var IMAGE_BUILDER_DEFAULTS = \{([^}]*)\}", bundle)
    assert m, "IMAGE_BUILDER_DEFAULTS missing"
    picked = re.findall(r'"([^"]+)"', m.group(1))
    assert picked == ["none", "free", "none", "none"], picked  # nothing of the artist's presets picked


_ROUTE_PROBE = r"""
import asyncio, importlib.util, json, sys
from pathlib import Path
tree, hermes = Path(sys.argv[1]), sys.argv[2]
sys.path.insert(0, hermes)
spec = importlib.util.spec_from_file_location("film_suite_tree_plugin_api", tree / "dashboard" / "plugin_api.py")
api = importlib.util.module_from_spec(spec); sys.modules[spec.name] = api; spec.loader.exec_module(api)
import httpx
from fastapi import FastAPI
app = FastAPI(); app.include_router(api.router)
async def call():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        return await client.post("/projects/image-producer/catalog", json={"schema": "studio.image-producer-operation/1", "kind": "image_producer_catalog"})
r = asyncio.run(call())
body = r.json()
print("ROUTE " + json.dumps({"status": r.status_code, "axes": body.get("axes"), "options": body.get("options")}))
"""


def test_tree_image_builder_catalog_route_loads_empty(tree, tmp_path):
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_HOME": str(tmp_path / "home"), "LOCALAPPDATA": str(tmp_path / "lad")}
    run = subprocess.run([sys.executable, "-c", _ROUTE_PROBE, str(tree), str(HERMES)], capture_output=True, text=True,
                         encoding="utf-8", errors="replace", env=env, timeout=300, cwd=str(tmp_path))
    line = next((l for l in run.stdout.splitlines() if l.startswith("ROUTE ")), None)
    assert line, run.stdout[-2000:] + run.stderr[-4000:]
    result = json.loads(line[6:])
    assert result == {"status": 200, "axes": [], "options": []}


def test_lora_evidence_reason_names_no_file():
    sys.path.insert(0, str(ROOT / "backend" / "film-suite" / "dashboard" / "generation"))
    try:
        import importlib
        run = importlib.import_module("image_workflow_run")
    finally:
        sys.path.pop(0)
    for target, proof in run.LORA_EVIDENCE.items():
        assert "lora" not in proof, target
        reason = run.lora_support(target, "anima")["reason"]
        assert ".safetensors" not in reason and "/" not in reason, reason
        assert re.fullmatch(r"Rendered with an? .+ LoRA on \d{4}-\d{2}-\d{2}", reason), reason
