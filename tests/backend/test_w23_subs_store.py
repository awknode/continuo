"""Lane w23-subs: state/subtitles.json behind ProjectStore's lock and atomic publish (pattern of planning/store.py).

A missing file reads empty; a saved document reads back equal; a damaged file is a named refusal and is left as it is
(never reset); another project's id is refused; an invalid document is never written.
"""
from __future__ import annotations

import json

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import load_repository_plugin_api

S = support.submodule("subtitles")
STORE = support.submodule("subtitle_store")
R24 = {"num": 24, "den": 1}


@pytest.fixture()
def project(tmp_path):
    api = load_repository_plugin_api()
    recent = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = recent.create_project(directory, name="Subtitles project", approved_roots=[str(tmp_path)])
    return {"store": STORE.SubtitleStore(recent.project_store), "dir": directory, "id": created["project"]["project_id"]}


def _doc():
    words = [{"w": w, "start": 10 + 8 * i, "end": 16 + 8 * i} for i, w in enumerate("The ferry log is gone".split())]
    doc = S.empty()
    entry = S.timeline_entry(doc, "tl_main", create=True)
    entry["cues"] = S.build_cues(words, rate=R24, rules=entry["track"]["rules"])
    doc["revision"] = 1
    return doc


def test_missing_reads_empty_and_a_save_reads_back(project):
    with project["store"].open(project["dir"], project["id"]) as tx:
        assert tx.load() == S.empty()
        tx.save(_doc())
    with project["store"].open(project["dir"], project["id"]) as tx:
        back = tx.load()
    assert back["revision"] == 1 and back["timelines"]["tl_main"]["cues"][0]["text"] == "The ferry log is gone"
    assert (project["dir"] / "state" / "subtitles.json").is_file()


def test_a_damaged_file_is_refused_and_left_as_it_is(project):
    target = project["dir"] / "state" / "subtitles.json"
    target.parent.mkdir(exist_ok=True)
    for raw in (b"{not json", json.dumps({**S.empty(), "revision": -1}).encode(), b"\xef\xbb\xbf" + json.dumps(S.empty()).encode(),
                b'{"schema": "studio.subtitles/1", "schema": "x", "revision": 0, "timelines": {}}'):
        target.write_bytes(raw)
        with pytest.raises(S.SubtitleRefusal) as exc:
            with project["store"].open(project["dir"], project["id"]) as tx:
                tx.load()
        assert exc.value.reason_code == "subtitles_document_invalid"
        assert target.read_bytes() == raw


def test_an_invalid_document_is_never_written(project):
    doc = _doc()
    doc["timelines"]["tl_main"]["cues"].append(dict(doc["timelines"]["tl_main"]["cues"][0]))   # duplicate id, overlap
    with pytest.raises(S.SubtitleRefusal):
        with project["store"].open(project["dir"], project["id"]) as tx:
            tx.save(doc)
    assert not (project["dir"] / "state" / "subtitles.json").exists()


def test_another_projects_id_is_refused(project):
    with pytest.raises(Exception) as exc:
        with project["store"].open(project["dir"], "prj_" + "0" * 32) as tx:
            tx.load()
    assert getattr(exc.value, "code", "") == "project_scope_mismatch"
