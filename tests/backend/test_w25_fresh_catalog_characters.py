"""w25-fresh2 (BCK-205/207): the published catalog tree carries no character preset.

Maintainer decision: the catalog carries no characters (the Image Builder works without them). ``scripts/build-catalog.py`` drops every ``character`` option of the builder catalog, the signature outfits
named after the same handles, their thumbnails and the renderer's English names for those labels. The public
source carries none of them either; the maintainer's private overlay (CONTINUO_PRIVATE_OVERLAY) keeps them. The tree's own Image Builder catalog route still loads (no missing thumbnail, Character empty).
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

import pytest

from tests.backend.helpers import private_builder_catalog_or_skip

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
REPO_CATALOG = ROOT / "backend" / "film-suite" / "dashboard" / "image_builder" / "krea2-builder-catalog.v1.json"
TREE_CATALOG = Path("dashboard") / "image_builder" / "krea2-builder-catalog.v1.json"


def _repo_characters() -> list[dict]:
    return [o for o in json.loads(REPO_CATALOG.read_text(encoding="utf-8"))["options"] if o["axis"] == "character"]


def _private_characters() -> list[dict]:
    return [o for o in private_builder_catalog_or_skip()[0]["options"] if o["axis"] == "character"]


def _handles() -> list[str]:
    tokens = set()
    for option in _private_characters():
        if not option["key"].startswith("nousgirl"):  # the Hermes mascot (its brand mark ships, MIT, Nous Research)
            tokens |= {option["key"], option["label"]}
    return sorted(tokens, key=len, reverse=True)


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("w25fresh2") / "catalog"
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)}
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def test_repository_carries_no_character():
    assert _repo_characters() == []
    assert not (REPO_CATALOG.parent / "thumbs" / "char").exists()


def test_private_overlay_keeps_every_character():
    characters = _private_characters()
    folder = private_builder_catalog_or_skip()[1]
    assert len(characters) >= 20 and any(o["key"] == "nousgirl" for o in characters)
    assert all((folder / o["thumb"]).is_file() for o in characters)


def _png_without_pixel_data(data: bytes) -> bytes:
    """A PNG's chunks without IDAT: compressed pixel bytes can spell a handle by chance (w39: four letters of a handle in a screenshot).
    Every other chunk, text chunks included, stays in the scan."""
    kept, i = [data[:8]], 8
    while i + 12 <= len(data):
        size = int.from_bytes(data[i:i + 4], "big")
        if data[i + 4:i + 8] != b"IDAT":
            kept.append(data[i:i + 12 + size])
        i += 12 + size
    return b"".join(kept)


def test_tree_has_no_character_thumbs_and_no_handle(tree):
    rels = [p.relative_to(tree).as_posix() for p in tree.rglob("*") if p.is_file()]
    assert not [r for r in rels if "thumbs/char" in r]
    assert not (tree / "dashboard" / "image_builder" / "thumbs" / "char").exists()
    handles = _handles()
    assert len(handles) > 30
    rx = re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(h) for h in handles) + r")(?![A-Za-z0-9])", re.I)
    hits = []
    for path in sorted(p for p in tree.rglob("*") if p.is_file()):
        rel = path.relative_to(tree).as_posix()
        if rx.search(path.name):
            hits.append(f"{rel}: file name")
        data = path.read_bytes()
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            data = _png_without_pixel_data(data)
        if rel.endswith(".gz"):
            import gzip
            data = gzip.decompress(data)
        m = rx.search(data.decode("latin-1"))
        if m:
            hits.append(f"{rel}: {m.group(0)}")
    assert hits == [], "\n".join(hits[:40])
    info = json.loads((tree / "BUILD-INFO.json").read_text(encoding="utf-8"))
    assert info["builder_options_removed"]["character"] == len(_repo_characters())


def test_tree_catalog_names_only_shipped_thumbs(tree):
    catalog = json.loads((tree / TREE_CATALOG).read_text(encoding="utf-8"))
    assert [o for o in catalog["options"] if o["axis"] == "character"] == []
    # w27-catalog (maintainer decision) replaces the kept axes: no builder option ships, so every axis is hidden.
    assert catalog["options"] == [] and catalog["axes"] == []
    missing = [o["thumb"] for o in catalog["options"] if o.get("thumb") and not (tree / TREE_CATALOG.parent / o["thumb"]).is_file()]
    assert missing == []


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
print("ROUTE " + json.dumps({"status": r.status_code, "axes": body.get("axes"), "options": [[o["axis"], o["key"], bool(o.get("thumb_data_url"))] for o in body.get("options", [])]}))
"""


def test_tree_image_builder_catalog_route_loads_without_characters(tree, tmp_path):
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_HOME": str(tmp_path / "home"), "LOCALAPPDATA": str(tmp_path / "lad")}
    run = subprocess.run([sys.executable, "-c", _ROUTE_PROBE, str(tree), str(HERMES)], capture_output=True, text=True,
                         encoding="utf-8", errors="replace", env=env, timeout=300, cwd=str(tmp_path))
    line = next((l for l in run.stdout.splitlines() if l.startswith("ROUTE ")), None)
    assert line, run.stdout[-2000:] + run.stderr[-4000:]
    result = json.loads(line[6:])
    assert result["status"] == 200
    # w27-catalog replaces "Character listed with >= 90 other tiles": the published catalog has no axis and no tile.
    assert result["axes"] == [] and result["options"] == []


def test_tree_bundle_has_no_removed_label_names(tree):
    bundle = (tree / "desktop" / "plugin.js").read_text(encoding="utf-8")
    # w48-os5: the renderer carries no label table at all (the English names live in the private catalog's label_en);
    # no removed label or English name of a removed character or outfit is in the bundle.
    assert not re.search(r"\b(?:var|const|let)\s+IMAGE_\w*_EN\s*=", bundle)
    options = [o for o in private_builder_catalog_or_skip()[0]["options"] if o["axis"] in ("character", "outfit") and not o.get("neutral")]
    names = {o[f] for o in options for f in ("label", "label_en", "source_label") if o.get(f) and len(o[f]) > 7}
    assert len(names) > 20
    assert [n for n in names if f'"{n}"' in bundle] == []
