"""Lane w25-cutfix item 3 (Install 130, Sample film 2): after the Media rebuild every shot-0x.mp4 tile carried a stills
badge "2" and the footer said "35 of 74": a Sample film made before w23-first holds each drawn picture twice, once as
an owned (imported) picture and once as the copy sample_1.py put into <project>/pictures/. Both are the same bytes.

Reference: Lightroom's import skips "suspected duplicates" by content; Resolve's Media Pool shows one clip per file.
The fix merges by content, never by deleting the artist's file: the feed names an imported picture's source_sha256,
the folder listing names each picture's sha256, and the column shows one tile per content.
"""
from __future__ import annotations

import base64
import hashlib

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared fixture (scratch home, ffmpeg)


def test_imported_picture_and_its_folder_copy_carry_the_same_content_id(env):  # noqa: F811
    _api, call, tmp = env
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert out["ok"], out
    pid = out["data"]["project"]["project_id"]
    folder = tmp / "Projects" / "Sample film"
    # The old sample (before w23-first) also copied the drawn pictures into the project folder.
    sample = _api._SAMPLE_DIR if hasattr(_api, "_SAMPLE_DIR") else None
    assert sample is not None
    (folder / "pictures").mkdir()
    # w39-p2-sampleB: the sample's pictures are JPEGs now; exactly six, so the glob cannot pass on an empty folder.
    shots = sorted((sample / "pictures").glob("*.jpg"))
    assert [s.name for s in shots] == [f"shot-0{n}.jpg" for n in range(1, 7)], shots
    for shot in shots:
        (folder / "pictures" / shot.name).write_bytes(shot.read_bytes())
    feed = call("continuo_media_feed", schema="studio.media-feed/1", owner_scope=f"film_owner:{pid}", limit=100)
    assert feed["ok"], feed
    pictures = [i for i in feed["data"]["items"] if i.get("kind") == "image"]
    assert len(pictures) == 6
    imported = {i.get("source_sha256") for i in pictures}
    want = {hashlib.sha256(p.read_bytes()).hexdigest() for p in (folder / "pictures").glob("*.jpg")}
    assert imported == want, (imported, want)
    listed = call("continuo_media_list", project_ref={"project_id": pid})
    assert listed["ok"], listed
    stills = [a for a in listed["data"]["assets"] if a["kind"] == "image"]
    assert len(stills) == 6 and {a.get("sha256") for a in stills} == want
    # Nothing was deleted: the artist's copies stay in the folder.
    assert len(list((folder / "pictures").glob("*.jpg"))) == 6
