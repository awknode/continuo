"""Lane w23-subs (CUT-173): subtitles.changed tells the open Cut that the subtitle track moved (page or Hermes).

Pattern of timeline.changed: {project_id, revision, by}; only the two authors, a positive revision and a token id
pass; the page listens to the same name (plugin-events.js), so a Hermes edit reaches the open Cut without a reload.
"""
from __future__ import annotations

import importlib.util
import re
from unittest import mock

from tests.backend.helpers import repository_root

DASHBOARD = repository_root() / "backend" / "film-suite" / "dashboard"
EVENTS_JS = repository_root() / "desktop" / "film-suite" / "src" / "shared" / "api" / "plugin-events.js"


def _events():
    spec = importlib.util.spec_from_file_location("film_suite_events_w23_subs", DASHBOARD / "film_events.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_subtitles_changed_is_a_contract_event_with_project_revision_and_author():
    events = _events()
    sent: list[tuple[str, dict]] = []
    with mock.patch.object(events, "_send", lambda name, body: sent.append((name, body)) or True):
        assert "subtitles.changed" in events.EVENTS
        assert events.subtitles_changed("prj_1234", 3, "hermes") is True
        assert events.subtitles_changed("prj_1234", 4, "artist") is True
    assert [name for name, _ in sent] == ["subtitles.changed", "subtitles.changed"]
    assert set(sent[0][1]) == {"v", "at", "project_id", "revision", "by"}
    assert (sent[0][1]["project_id"], sent[0][1]["revision"], sent[0][1]["by"]) == ("prj_1234", 3, "hermes")
    assert sent[1][1]["by"] == "artist"


def test_subtitles_changed_refuses_paths_bad_revisions_and_unknown_authors():
    events = _events()
    sent: list[str] = []
    with mock.patch.object(events, "_send", lambda name, body: sent.append(name) or True):
        assert events.subtitles_changed("C:/Users/artist", 3, "hermes") is False
        assert events.subtitles_changed("prj_1", 0, "hermes") is False
        assert events.subtitles_changed("prj_1", True, "hermes") is False
        assert events.subtitles_changed("prj_1", "3", "hermes") is False
        assert events.subtitles_changed("prj_1", 3, "someone") is False
    assert sent == []


def test_the_page_listens_to_subtitles_changed():
    names = re.search(r"const PLUGIN_EVENT_NAMES = \[([^\]]*)\]", EVENTS_JS.read_text(encoding="utf-8")).group(1)
    assert "'subtitles.changed'" in names
    # The page's list equals the backend contract minus the backend-only hello order: every backend event is heard.
    page = set(re.findall(r"'([a-z.]+)'", names))
    assert set(_events().EVENTS) == page
