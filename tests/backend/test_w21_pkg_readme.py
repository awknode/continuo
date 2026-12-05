"""w21-pkg item 2 (BCK-206): the catalog tree carries a judge's README, rendered by scripts/build-catalog.py from
catalog/README.template.md, scripts/catalog-disclosures.json and workflows/model-sources.json, not the dev README.

Reference: Hermes catalog-submission.md rule 13 (disclose network, subprocesses, background work, state, private
access in the README) and the review (codex2-submission.md finding 3: the dev README with AGENTS.md, scripts and a
paid provider was copied verbatim).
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

from tests.backend.media_fixture import standin_media

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("w21pkgreadme") / "catalog"
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    env.update({"PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)})
    media = standin_media(out.parent / "media")
    # w39 second pin: the real README pictures weigh megabytes (4.6 MB at the second pin). With the tiny stand-ins the
    # size sentence passed while the published README said 17 MB for a 21.8 MB tree, because the build measured the
    # tree before it copied the pictures. One stand-in of about 3 MB (noise does not compress) makes that visible.
    import random
    from PIL import Image
    Image.frombytes("RGB", (1000, 1000), random.Random(39).randbytes(3_000_000)).save(media / "hero.png")
    assert (media / "hero.png").stat().st_size > 2_500_000
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list",
                          "--media", str(media)],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def _readme(tree: Path) -> str:
    return (tree / "README.md").read_text(encoding="utf-8")


def test_readme_is_the_catalog_readme_not_the_dev_readme(tree):
    text = _readme(tree)
    assert text != (ROOT / "README.md").read_text(encoding="utf-8")
    assert text.startswith("# Continuo\n")
    for banned in ("FLUX 3", "GMI", "Nous Portal", "managed", "AGENTS.md", "install-local", "{{"):
        assert banned not in text, banned
    assert "hermes plugins install film-suite" in text and "hermes plugins enable film-suite" in text
    assert "restart Hermes" in text
    assert "Sample film" in text and "MP4" in text
    # w39-p2-sampleB: the README says what the sample is made of, in the manifest's terms (sample.json "licence").
    sentence = ("six pictures are AI-generated with Krea 2 Turbo; the script and the music are CC0 (free to reuse).")
    assert sentence in " ".join(text.split()), "README sample sentence"
    assert "drawn pictures" not in text and "all CC0" not in text


def test_readme_states_machine_parts_and_measured_sizes(tree):
    text = _readme(tree)
    assert "Windows 11" in text and "GPU is optional" in text
    m = re.search(r"the plugin (\d+) MB; its Python packages (\d+) MB", text)
    assert m, text
    tree_mb = sum(p.stat().st_size for p in tree.rglob("*") if p.is_file()) / 1e6
    assert abs(int(m.group(1)) - tree_mb) <= 1, (m.group(1), tree_mb)
    assert "FILM_SUITE_COMFY_ROOT" in text and "ffmpeg" in text
    sources = json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8-sig"))
    h3 = sum(sources["models"][f]["bytes"] for f in sources["workflows"]["minimax-h3-t2v"]["models"])
    assert f"| minimax-h3-t2v |" in text and f"{h3 / 1e9:.2f} GB" in text
    for name in sources["workflows"]:
        assert f"| {name} |" in text, name
    assert "ComfyUI core ResolutionSelector (ComfyUI >= 0.25.0)" in text  # w21-pkg item 6 (VID-152)


def test_readme_discloses_every_entry_of_catalog_disclosures(tree):
    text = _readme(tree)
    d = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))
    assert "## What this plugin does on your machine" in text
    items = (list(d["network_hosts"]) + d["documentation_hosts"] + d["citation_hosts"]["hosts"] + d["subprocesses"]
             + d["background_workers"] + d["state_locations"] + d["hermes_internals"]
             + list(d["subprocess_purposes"].values()) + list(d["network_hosts"].values()) + list(d["external_parts"].values()))
    missing = [i for i in items if i not in text]
    assert not missing, missing
    assert set(d["subprocess_purposes"]) == set(d["subprocesses"])
