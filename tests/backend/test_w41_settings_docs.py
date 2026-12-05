"""Lane w41-settings item 6: the README and the Continuo skill name the setting first, the variable as override, and that
another machine receives prompts and pictures; the skill says what Hermes may not set."""
from __future__ import annotations

import json

from tests.backend.helpers import repository_root

ROOT = repository_root()


def test_readme_names_the_setting_first_and_the_variable_as_override():
    readme = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    row = next(line for line in readme.splitlines() if line.startswith("| ComfyUI | For generation |"))
    assert row.index("Hermes Settings › Plugins › Continuo") < row.index("FILM_SUITE_COMFY_URL")
    assert "overrides the setting" in row and "sends your prompts and pictures to that machine" in row
    assert "no restart" in row
    disclosures = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))
    comfy = disclosures["external_parts"]["ComfyUI"]
    assert "plugin setting comfy_url" in comfy and "another machine receives the prompts and pictures" in comfy


def test_skill_names_the_tools_and_the_limit():
    text = (ROOT / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md").read_text(encoding="utf-8")
    assert "`continuo_settings_*`" in text and "`continuo_settings_write`" in text
    assert "another machine is refused for you" in text and "prompts and pictures" in text
