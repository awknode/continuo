"""w22-dlv item 3 (BCK-214): the Sample film shows the shared plan: shots with records and storyboard pictures,
a blocked previz for scene 1 and the pad loaded in Audio, not only a cut.

Base 042e516f: Board had empty shot placeholders (the script had no shot lines), Previz said "Scene 1 · no shots",
Audio said "No track loaded" (independent judge review).
"""
from __future__ import annotations

import json
from pathlib import Path

from tests.backend.test_w21_pkg_sample import SAMPLE, env  # noqa: F401 - the shared sample fixture


def test_the_sample_script_has_one_shot_line_per_clip_and_stays_honest():
    text = (SAMPLE / "script.fountain").read_text(encoding="utf-8")
    manifest = json.loads((SAMPLE / "sample.json").read_text(encoding="utf-8"))
    # Changed by w39-p2-sampleB: the pictures are AI-generated photographic stills, no longer drawn ("Illustrated", CC0):
    # the script's Notes, the manifest and its licence say so, each pinned exactly.
    notes = [line for line in text.splitlines() if line.startswith("Notes:")]
    assert notes == ["Notes: Made for Continuo's sample project. Pictures: AI-generated with Krea 2 Turbo, shown as still clips, "
                     "no generated video. Script and music: CC0."], notes
    assert "Illustrated" not in text and "drawn" not in text and "illustrated" not in manifest, manifest
    assert manifest["licence"] == "CC0-1.0 (script, music). Pictures: AI-generated with Krea 2 Turbo."
    assert all(set(s["details"]) >= {"size", "type", "angle", "move", "lens"} for s in manifest["shots"]), manifest
    # Two people (INES, FERRYMAN): the introduction names the cue, never "A FERRYMAN".
    assert "A FERRYMAN" not in text


def test_a_new_sample_has_shots_storyboard_previz_and_its_song(env):  # noqa: F811
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert out["ok"], out
    sample = out["data"]["sample"]
    assert sample["shots"] == 6 and sample["storyboard"] == 6 and sample["previz_cameras"] == 6, sample  # w39-p2-previz: every scene blocked
    ref = {"project_id": out["data"]["project"]["project_id"]}
    script = call("continuo_script_read", project_ref=ref)["data"]
    shots = script["derived"]["shots"]
    assert [s["text"] for s in shots] == ["WIDE ON THE PIER", "CLOSE ON INES", "ON THE FERRYMAN", "WIDE ON THE LIGHTHOUSE",
                                          "INSERT THE CABIN LAMP", "WIDE ON THE FERRY"], shots
    plan = call("continuo_shot_plan_read", project_ref=ref)["data"]
    records = [plan["shots"][s["id"]] for s in shots]
    assert [r["details"]["size"] for r in records] == ["EWS", "CU", "MS", "WS", "INSERT", "EWS"], records
    assert all(len(r["pictures"]) == 1 and r["pictures"][0]["role"] == "storyboard" for r in records), records
    # The storyboard pictures are the project's own pictures (Media feed), so the Board shows them.
    feed = call("continuo_media_feed", schema="studio.media-feed/1", owner_scope=f"film_owner:{ref['project_id']}")
    assert feed["ok"], feed
    feed = feed["data"]
    ids = {i["item_id"] for i in feed["items"] if i["kind"] == "image"}
    assert {r["pictures"][0]["item"] for r in records} <= ids, (records, ids)
    scene1 = shots[0]["scene"]
    previz = call("continuo_previz_read", project_ref=ref, scene=scene1)["data"]
    assert previz["ok"] and len(previz["scenes"][scene1]["figures"]) == 2, previz
    # w39-p2-previz: every scene is blocked, every shot has its camera, and each set is built from the kit for the
    # place in its heading (harbour: pier, water, ferry; lighthouse; ferry cabin with its lamp)
    whole = call("continuo_previz_read", project_ref=ref)["data"]
    assert set(whole["cameras"]) == {s["id"] for s in shots}, whole["cameras"]
    scenes = list(dict.fromkeys(s["scene"] for s in shots))
    names = [{b["name"] for b in whole["scenes"][sc]["boxes"]} for sc in scenes]
    assert {"Pier", "Water", "Ferry"} <= names[0] and {"Lighthouse", "Water", "Rocks"} <= names[1] and {"Cabin", "Cabin lamp"} <= names[2], names
    figs = [{f["name"]: f["pose"] for f in whole["scenes"][sc]["figures"]} for sc in scenes]
    # w39-p2-previz2: the Ferryman \"coils a rope\" (the kit pose coil); in the cabin he \"turns a brass key\" at the console
    assert figs[0] == {"FERRYMAN": "coil", "INES": "sit"} and figs[1] == {"INES": "walk"} and set(figs[2]) == {"FERRYMAN", "INES"}, figs
    assert "Suitcase" in names[0] and "Rope" in names[0], names[0]
    cab = whole["scenes"][scenes[2]]
    fm, con = next(f for f in cab["figures"] if f["name"] == "FERRYMAN"), next(b for b in cab["boxes"] if b["name"] == "Console")
    assert abs(fm["pos"][0] - con["pos"][0]) < 0.8 and abs(fm["pos"][1] - con["pos"][2]) < 0.8, (fm, con)
    state = call("continuo_project_state", project_ref=ref)["data"]
    assert Path(state["state"]["musicTrack"]).name == "harbour-pad.mp3", state["state"].get("musicTrack")
