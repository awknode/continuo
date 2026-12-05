"""w31-fix4 item 0 (P1 IMG-217): a picture Hermes submits directly (continuo_image_workflow_submit, not through the page)
is announced as Hermes' own: the submit's jobs.changed names the scope and ``by: "hermes"``, so an open Image page (every
window) shows the running job at once with origin Hermes; a page submit stays the artist's. Reference: Resolve's render
queue and Lightroom's activity bar show every job of the session, whoever started it.
"""
from __future__ import annotations

import asyncio
from unittest import mock

from tests.backend import test_image_batch_lora as batch


def _submit(caller):
    sent = []

    async def action(scene, run):
        api = scene.api
        token = api._FILM_CALLER.set(caller) if caller else None
        try:
            with mock.patch.object(api.film_events, "_send", lambda event, payload: sent.append((event, payload)) or True), \
                    mock.patch.object(api, "_job_authors_note", lambda *a, **k: None):
                answer = (await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(batch=2))).json()
        finally:
            if token is not None:
                api._FILM_CALLER.reset(token)
        sent.append(("answer", answer))
    asyncio.run(batch._scene(action))
    answer = sent.pop()[1]
    return answer, [p for e, p in sent if e == "jobs.changed" and p.get("reason") == "submitted"]


def test_a_hermes_direct_submit_is_announced_as_hermes_with_its_scope():
    answer, submitted = _submit("hermes")
    ids = [job["image_producer_job_id"] for job in answer["run"]["jobs"]]
    assert submitted, "the submit announces its jobs"
    assert sorted(i for p in submitted for i in p["job_ids"]) == sorted(ids), submitted
    assert all(p.get("by") == "hermes" and p.get("owner_scope") == batch.support.SCOPE for p in submitted), submitted


def test_a_page_submit_is_announced_as_the_artist():
    _answer, submitted = _submit(None)
    assert submitted and all(p.get("by") == "artist" for p in submitted), submitted
