"""Lane w45-s1 item 6 (MED-108): every picture of a batch Hermes started is by Hermes; never contacts ComfyUI.

Seen: pictures 2 to 4 of a Hermes batch read "by artist" in the media feed and on the Media page. A run has one author,
whoever started it: the run's members point at member 0 (``job_runs``), and the author of member 0 is the author of
every member. The Hermes bridge action (``continuo_image_action generate``) notes only the job it names (member 0).
"""
from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path
from unittest import mock

from tests.backend import test_image_batch_lora as batch


def _run(caller, *, bridge_note_head=False):
    out = {}

    async def action(scene, run):
        api = scene.api
        token = api._FILM_CALLER.set(caller) if caller else None
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(api, "_job_authors_path", return_value=Path(tmp) / "job-authors.sqlite3"):
                try:
                    answer = (await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(batch=4))).json()
                finally:
                    if token is not None:
                        api._FILM_CALLER.reset(token)
                ids = [job["image_producer_job_id"] for job in answer["run"]["jobs"]]
                if bridge_note_head:
                    # what __init__._note_hermes_image_jobs does for a page-sent Generate Hermes asked for: member 0 only
                    import sqlite3
                    connection = sqlite3.connect(str(Path(tmp) / "job-authors.sqlite3"))
                    with connection:
                        connection.execute("INSERT OR REPLACE INTO job_authors (job_id, by, at) VALUES (?, 'hermes', 0)", (ids[0],))
                    connection.close()
                items = [{"item_id": job_id} for job_id in ids]
                api._job_authors_tag(items)
                jobs = [{"job_id": job_id} for job_id in ids]
                api._job_authors_apply(jobs)
                out.update(ids=ids, media=[i["by"] for i in items], jobs=[j["by"] for j in jobs])
    asyncio.run(batch._scene(action))
    return out


def test_every_member_of_a_hermes_batch_is_by_hermes():
    result = _run("hermes")
    assert len(result["ids"]) == 4
    assert result["media"] == ["hermes"] * 4, result
    assert result["jobs"] == ["hermes"] * 4, result


def test_a_page_batch_that_hermes_asked_for_is_by_hermes_on_every_member():
    result = _run(None, bridge_note_head=True)
    assert result["media"] == ["hermes"] * 4, result
    assert result["jobs"] == ["hermes"] * 4, result


def test_a_page_batch_stays_the_artists():
    result = _run(None)
    assert result["media"] == ["artist"] * 4, result
