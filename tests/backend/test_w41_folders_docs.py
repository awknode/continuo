"""Lane w41-folders item 4: the README, the disclosures and the Continuo skill name the two folders as settings first,
the variables as overrides, and the skill says Hermes may not set them."""
from __future__ import annotations

import json

from tests.backend.helpers import repository_root

ROOT = repository_root()


def test_readme_names_the_folder_settings_first_and_the_variables_as_overrides():
    readme = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    row = next(line for line in readme.splitlines() if line.startswith("| ComfyUI&nbsp;folders | For generation |"))
    setting = row.index("Hermes Settings › Plugins › Continuo › ComfyUI folder and Models folder")
    assert setting < row.index("FILM_SUITE_COMFY_ROOT") and setting < row.index("FILM_SUITE_COMFY_MODELS")
    assert "override the settings" in row and "no restart" in row and "Only you set these folders" in row
    mac = readme[readme.index("- **ComfyUI folder** (models and custom nodes)"):]
    mac = mac[:mac.index("\n- **", 5)]
    assert mac.index("Hermes Settings › Plugins › Continuo › ComfyUI folder") < mac.index("FILM_SUITE_COMFY_ROOT")
    assert "`FILM_SUITE_COMFY_ROOT` overrides the setting" in mac
    assert "names another one" not in readme


def test_disclosures_name_where_the_folders_come_from():
    comfy = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))["external_parts"]["ComfyUI"]
    assert comfy.index("FILM_SUITE_COMFY_ROOT when set, else the plugin setting comfy_root") < comfy.index("FILM_SUITE_COMFY_MODELS when set, else the plugin setting comfy_models")
    assert "set by the artist only" in comfy


def test_skill_says_hermes_may_not_set_the_folders():
    text = (ROOT / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md").read_text(encoding="utf-8")
    flat = " ".join(text.split())
    assert "(`comfy_root`, `comfy_models`)" in flat and "never set or clear them" in flat
    assert "a folder is always the artist's to approve" in flat
