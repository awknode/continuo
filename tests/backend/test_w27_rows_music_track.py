"""w27-rows item 1 (P1 VID-154 rest): the shot's song is stored project-relative.

Maintainer check on Install 132: a fresh Sample film's shoot.json held musicTrack as the ABSOLUTE path
C:\\Users\\artist\\...\\Sample film 9\\sound\\harbour-pad.mp3, so a moved or renamed project folder lost its song.
Reference: Resolve / Premiere / FCP keep media inside the library relative to it; the project manifest already stores
its approved folders that way (p12-med, _root_to_disk). Readers still receive the absolute path.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared sample fixture


def _stored(folder: Path) -> dict:
    return json.loads((folder / "state" / "shoot.json").read_text(encoding="utf-8"))


def test_a_fresh_sample_stores_its_song_relative_and_reads_it_absolute(env):  # noqa: F811
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert out["ok"], out
    folder = tmp / "Projects" / "Sample film"
    assert _stored(folder)["state"]["musicTrack"] == "sound/harbour-pad.mp3", _stored(folder)["state"]["musicTrack"]
    ref = {"project_id": out["data"]["project"]["project_id"]}
    state = call("continuo_project_state", project_ref=ref)["data"]
    assert Path(state["state"]["musicTrack"]) == folder / "sound" / "harbour-pad.mp3", state["state"]["musicTrack"]


def test_a_track_chosen_later_is_stored_relative_and_one_outside_stays_absolute(env):  # noqa: F811
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    folder = tmp / "Projects" / "Sample film"
    ref = {"project_id": out["data"]["project"]["project_id"]}
    current = call("continuo_project_state", project_ref=ref)["data"]
    inside = str(folder / "sound" / "harbour-pad.mp3")
    wrote = call("continuo_project_state_write", project_ref=ref, expected_revision=current["revision"],
                 state={**current["state"], "musicTrack": inside})
    assert wrote["ok"], wrote
    assert _stored(folder)["state"]["musicTrack"] == "sound/harbour-pad.mp3"
    outside = str(tmp / "elsewhere" / "song.mp3")
    again = call("continuo_project_state", project_ref=ref)["data"]
    wrote = call("continuo_project_state_write", project_ref=ref, expected_revision=again["revision"],
                 state={**again["state"], "musicTrack": outside})
    assert wrote["ok"], wrote
    assert _stored(folder)["state"]["musicTrack"] == outside


def test_an_old_absolute_in_project_track_reads_and_a_moved_folder_keeps_its_song(env):  # noqa: F811
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    folder = tmp / "Projects" / "Sample film"
    ref = {"project_id": out["data"]["project"]["project_id"]}
    # A shoot.json written before this lane: the absolute path inside the project folder reads unchanged.
    raw = _stored(folder)
    raw["state"]["musicTrack"] = str(folder / "sound" / "harbour-pad.mp3")
    (folder / "state" / "shoot.json").write_text(json.dumps(raw), encoding="utf-8")
    state = call("continuo_project_state", project_ref=ref)["data"]
    assert Path(state["state"]["musicTrack"]) == folder / "sound" / "harbour-pad.mp3"
    assert state["revision"] == raw["revision"], (state["revision"], raw["revision"])  # reading writes nothing
    # The next real save (an edit) stores it relative; the folder moves (renamed), the song follows it. Re-saving the
    # same state is no change and writes nothing (test_a_save_that_changes_nothing_writes_no_revision).
    wrote = call("continuo_project_state_write", project_ref=ref, expected_revision=state["revision"],
                 state={**state["state"], "h3Prompt": "Ferry at dusk"})
    assert wrote["ok"] and _stored(folder)["state"]["musicTrack"] == "sound/harbour-pad.mp3", _stored(folder)
    moved = tmp / "Projects" / "Harbour renamed"
    shutil.move(str(folder), str(moved))
    store = _api._project_store_factory()
    read = store.read_shoot_state(str(moved), project_id=ref["project_id"])
    assert Path(read["state"]["musicTrack"]) == moved / "sound" / "harbour-pad.mp3", read["state"]["musicTrack"]
    assert Path(read["state"]["musicTrack"]).is_file()


def test_a_save_that_changes_nothing_writes_no_revision(env):  # noqa: F811
    # Maintainer check: opening Video on a fresh Sample film left shoot.json at revision 4 with no edit. The page
    # re-saves the state it opened (the absolute song path the reader hands it): that is no change of the shot.
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    folder = tmp / "Projects" / "Sample film"
    ref = {"project_id": out["data"]["project"]["project_id"]}
    opened = call("continuo_project_state", project_ref=ref)["data"]
    before = (folder / "state" / "shoot.json").read_bytes()
    again = call("continuo_project_state_write", project_ref=ref, expected_revision=opened["revision"], state=opened["state"])
    assert again["ok"] and again["data"]["revision"] == opened["revision"], again
    assert (folder / "state" / "shoot.json").read_bytes() == before
    edited = call("continuo_project_state_write", project_ref=ref, expected_revision=opened["revision"],
                  state={**opened["state"], "h3Prompt": "Ferry at dusk"})
    assert edited["ok"] and edited["data"]["revision"] == opened["revision"] + 1, edited


def test_reading_the_project_in_another_spelling_writes_nothing(env):  # noqa: F811
    # The manifest stores the project folder as "." (resolved against the folder it is read from); the page, Recent and
    # Hermes may name the same folder in another case or with other slashes. Base: every such read repaired the roots
    # mirror and wrote a new shoot revision (rev 3 -> 4 -> 5 with no edit).
    api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    folder = tmp / "Projects" / "Sample film"
    pid = out["data"]["project"]["project_id"]
    before = (folder / "state" / "shoot.json").read_bytes()
    store = api._project_store_factory()
    for spelling in (str(folder).upper(), str(folder).lower(), str(folder).replace("\\", "/")):
        read = store.read_shoot_state(spelling, project_id=pid)
        assert read["revision"] == json.loads(before)["revision"], (spelling, read["revision"])
        assert Path(read["state"]["musicTrack"]).name == "harbour-pad.mp3"
    assert (folder / "state" / "shoot.json").read_bytes() == before
