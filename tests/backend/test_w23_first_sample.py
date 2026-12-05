"""w23-first item 1 (BCK-216): a fresh Sample film looks finished on first open.

Reference: DaVinci Resolve / Final Cut Pro open their sample project as a finished project: its content is the
project's baseline (no review marks, no "changed by" banners) and it opens on the Edit page. Measured on Install 128
(e7756461): Media listed every shot picture twice (folder copy + owned import), the whole script was Hermes' pending
change (review record), Previz showed an open Hermes proposal, Cut a Hermes revision; the Hermes path landed on Script.
The sample is opened here the way Hermes opens it (the agent tool, caller "hermes"), the strictest case.
"""
from __future__ import annotations

import json

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared fixture (scratch home, ffmpeg)


def _open_sample(call, tmp):
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert out["ok"], out
    return out["data"], tmp / "Projects" / "Sample film"


def test_sample_pictures_appear_once_in_media(env):  # noqa: F811
    _api, call, tmp = env
    data, folder = _open_sample(call, tmp)
    assert data["sample"]["storyboard"] == 6, data
    # The owned pictures are the Media items; the folder holds no second copy of them.
    assert not (folder / "pictures").exists(), sorted(p.name for p in (folder / "pictures").iterdir())
    pid = data["project"]["project_id"]
    feed = call("continuo_media_feed", schema="studio.media-feed/1", owner_scope=f"film_owner:{pid}", limit=100)
    assert feed["ok"], feed
    pictures = [i for i in feed["data"]["items"] if i.get("kind") == "image"]
    assert len(pictures) == 6, [i.get("kind") for i in feed["data"]["items"]]
    # The clips and the pad stay in the folder (Cut streams folder clips).
    assert len(list((folder / "clips").glob("*.mp4"))) == 6 and (folder / "sound" / "harbour-pad.mp3").is_file()


def test_sample_content_is_the_baseline_not_a_hermes_change(env):  # noqa: F811
    _api, call, tmp = env
    data, _folder = _open_sample(call, tmp)
    ref = {"project_id": data["project"]["project_id"]}
    review = call("continuo_hermes_changes", project_ref=ref)
    assert review["ok"], review
    assert review["data"]["scenes"] == {}, review["data"]
    script = call("continuo_script_read", project_ref=ref)["data"]
    assert len(script["state"]["order"]) == 3 and script.get("by") != "hermes", {k: script.get(k) for k in ("by", "label")}
    timeline = call("continuo_timeline_read", project_ref=ref)["data"]
    assert timeline.get("by") != "hermes", {k: timeline.get(k) for k in ("by", "label", "revision")}
    previz = call("continuo_previz_read", project_ref=ref)["data"]
    assert [p for p in previz["proposals"] if p["state"] == "open"] == [], previz["proposals"]
    # Hermes still sees the same facts: 6 cameras (w39-p2-previz: every scene blocked, 3 accepted proposals, none
    # open), 6 shot records with a storyboard picture.
    assert len(previz["cameras"]) == 6, previz["cameras"]
    assert len(previz["proposals"]) == 3 and {p["state"] for p in previz["proposals"]} == {"accepted"}, previz["proposals"]
    plan = call("continuo_shot_plan_read", project_ref=ref)["data"]
    assert sum(1 for s in plan["shots"].values() if s.get("pictures")) == 6, json.dumps(plan)[:400]


def test_first_open_of_a_new_sample_lands_on_cut_then_never_again(env):  # noqa: F811
    api, call, tmp = env
    data, folder = _open_sample(call, tmp)
    pid = data["project"]["project_id"]
    import asyncio
    # Hermes builds the sample in its own process (bench finding): the landing is a marker in the project, not memory.
    assert (folder / "state" / "sample-landing.json").is_file()
    first = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=pid)))
    assert first.get("landing") == "timeline", first
    again = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=pid)))
    assert "landing" not in again and again["project"]["project_id"] == pid, again
    assert not (folder / "state" / "sample-landing.json").exists()
