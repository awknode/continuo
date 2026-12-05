"""Lane p6-name item 1 (PRJ-002, VID-060; Project charter decisions 3 + 10): ONE naming function with tokens.

studio_core/naming.py: result_name(template, project, page, scene, take_counter, now, suffix) with the tokens
{project} {page} {scene} {take} {date}; scene = the scene number or "free"; take = a per-project, per-page counter
that grows past 999 with no width limit; date = YYYYMMDD-HHMMSS local. A typed name wins as is; a collision gets
" (2)", " (3)" ...; unsafe characters are sanitised; a template without {take} and {date} is refused with the
reason code name_template_not_unique.
"""
from __future__ import annotations

import datetime
import importlib.util
import sys
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root

NOW = datetime.datetime(2026, 10, 29, 14, 5, 9)


@pytest.fixture(scope="module")
def naming():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "studio_core" / "naming.py"
    spec = importlib.util.spec_from_file_location("p6_name_naming", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_the_default_template_names_every_token(naming):
    assert naming.DEFAULT_TEMPLATE == "{project}_{page}_{scene}_{take}_{date}"
    name = naming.result_name(naming.DEFAULT_TEMPLATE, "ProjectA", "image", None, 3, NOW, ".png")
    assert name == "ProjectA_image_free_3_20261029-140509.png"
    assert naming.result_name(naming.DEFAULT_TEMPLATE, "ProjectA", "video", "12", 4, NOW, ".mp4") == \
        "ProjectA_video_12_4_20261029-140509.mp4"


def test_a_custom_template_uses_only_its_tokens(naming):
    assert naming.result_name("{page}-{take}", "ProjectA", "audio", "7", 1000, NOW, ".wav") == "audio-1000.wav"
    assert naming.result_name("Take {take} of {project}", "Die Bootsverleiherin", "image", None, 1, NOW, ".png") == \
        "Take 1 of Die-Bootsverleiherin.png"


def test_unsafe_characters_are_sanitised(naming):
    name = naming.result_name(naming.DEFAULT_TEMPLATE, 'A/B\\C:D*E?"F<G>H|I', "image", "3/4", 1, NOW, ".png")
    assert not any(ch in name for ch in '/\\:*?"<>|')
    assert name == "A-B-C-D-E-F-G-H-I_image_3-4_1_20261029-140509.png"
    assert naming.typed_name("  my: take?.  ", ".png") == "my- take-.png"


def test_a_template_without_take_and_date_is_refused(naming):
    for bad in ("{project}_{page}", "{project}_{scene}", "plain"):
        with pytest.raises(naming.NamingError) as caught:
            naming.validate_template(bad)
        assert caught.value.reason_code == "name_template_not_unique"
    for bad in ("{project}_{nope}_{take}", "{take}/x", "", "{take}" + "x" * 300):
        with pytest.raises(naming.NamingError) as caught:
            naming.validate_template(bad)
        assert caught.value.reason_code == "name_template_invalid"
    assert naming.validate_template("{date}") == "{date}"
    assert naming.validate_template("{take}") == "{take}"


def test_the_take_counter_is_per_project_per_page_and_grows_past_999(naming, tmp_path):
    project = tmp_path / "project"
    out = project / "output"
    out.mkdir(parents=True)
    first = naming.name_for(project, out, "ProjectA", "image", now=NOW, suffix=".png")
    second = naming.name_for(project, out, "ProjectA", "image", now=NOW, suffix=".png")
    video = naming.name_for(project, out, "ProjectA", "video", now=NOW, suffix=".mp4")
    assert first == "ProjectA_image_free_1_20261029-140509.png"
    assert second == "ProjectA_image_free_2_20261029-140509.png"
    assert video == "ProjectA_video_free_1_20261029-140509.mp4"
    # 1000 existing files of the rule (a project made before the counter was stored): numbering runs on.
    big = tmp_path / "big"
    big_out = big / "output"
    big_out.mkdir(parents=True)
    for take in range(1, 1001):
        (big_out / f"ProjectA_image_free_{take}_20261001-090000.png").write_bytes(b"")
    assert naming.name_for(big, big_out, "ProjectA", "image", now=NOW, suffix=".png") == \
        "ProjectA_image_free_1001_20261029-140509.png"
    assert naming.name_for(big, big_out, "ProjectA", "image", now=NOW, suffix=".png") == \
        "ProjectA_image_free_1002_20261029-140509.png"


def test_a_typed_name_wins_as_is_with_a_counter_only_on_collision(naming, tmp_path):
    project = tmp_path / "project"
    out = project / "output"
    out.mkdir(parents=True)
    assert naming.name_for(project, out, "ProjectA", "image", typed="Harbour at dusk", now=NOW, suffix=".png") == \
        "Harbour at dusk.png"
    (out / "Harbour at dusk.png").write_bytes(b"x")
    assert naming.name_for(project, out, "ProjectA", "image", typed="Harbour at dusk", now=NOW, suffix=".png") == \
        "Harbour at dusk (2).png"
    (out / "Harbour at dusk (2).png").write_bytes(b"x")
    assert naming.name_for(project, out, "ProjectA", "image", typed="Harbour at dusk.png", now=NOW, suffix=".png") == \
        "Harbour at dusk (3).png"
    # A typed name never moves the rule's counter.
    assert naming.name_for(project, out, "ProjectA", "image", now=NOW, suffix=".png") == \
        "ProjectA_image_free_1_20261029-140509.png"


def test_the_template_is_project_state_and_reset_returns_the_default(naming, tmp_path):
    project = tmp_path / "project"
    out = project / "output"
    out.mkdir(parents=True)
    assert naming.read_template(project) == naming.DEFAULT_TEMPLATE
    naming.write_template(project, "{project}-{take}")
    assert naming.read_template(project) == "{project}-{take}"
    assert naming.name_for(project, out, "ProjectA", "image", now=NOW, suffix=".png") == "ProjectA-1.png"
    with pytest.raises(naming.NamingError):
        naming.write_template(project, "{project}")
    assert naming.read_template(project) == "{project}-{take}"
    naming.write_template(project, None)
    assert naming.read_template(project) == naming.DEFAULT_TEMPLATE
    # The example the settings sheet shows is the next real name and reserves nothing.
    assert naming.preview(project, out, "ProjectA", "image", now=NOW, suffix=".png") == \
        "ProjectA_image_free_2_20261029-140509.png"
    assert naming.preview(project, out, "ProjectA", "image", now=NOW, suffix=".png") == \
        "ProjectA_image_free_2_20261029-140509.png"
