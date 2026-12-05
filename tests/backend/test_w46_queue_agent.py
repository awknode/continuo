"""Lane w46-a items A5 + A6: the video line as a stranger's agent meets it, only through agent_tools.handlers_for(api).

A5 (HER-094 acceptance): continuo_video_submit x3 -> three ids, one running, two waiting with positions; cancel of a
waiting one removes it; the four tool texts say what the line does. A6 (FRM-024): a refused submit and a line take that
fails at start both list as Hermes' jobs. Fake ComfyUI client and temp ledger of test_routes; nothing reaches an engine.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest import mock

import tests.backend.test_w46_queue_video_line as line_tests
from tests.backend.test_agent_route_tools import load_tools

_ARGS = line_tests._ARGS


class AgentLineTests(line_tests.LineRouteFixture):
    def setUp(self) -> None:
        super().setUp()
        self.tools = load_tools()
        self.handlers = self.tools.handlers_for(self.api)

    def call(self, name: str, args: dict) -> dict:
        return json.loads(asyncio.run(self.handlers[name](args)))

    def agent_submit(self, crid: str, seed: int, **fields) -> dict:
        return self.call("continuo_video_submit", {"schema": "studio.generation-request/1", "provider_id": "comfyui-local",
                                                   "target_id": "minimax-h3-t2v", "client_request_id": crid,
                                                   "args": {**_ARGS, "seed": seed}, **fields})

    def agent_jobs(self) -> list[dict]:
        answer = self.call("continuo_jobs_list", {"schema": "studio.jobs-list/1", "owner_scope": "film_owner:scratch"})
        self.assertTrue(answer["ok"], answer)
        return [job for job in answer["data"]["jobs"] if job["module"] == "shoot"]

    # --- A5 -------------------------------------------------------------------------------------------------------
    def test_three_agent_submits_give_three_ids_one_running_two_waiting_and_cancel_removes_one(self) -> None:
        answers = [self.agent_submit(f"cr-agent-{n}", n) for n in (1, 2, 3)]
        self.assertTrue(all(a["ok"] for a in answers), answers)  # waiting is no failure for the agent
        details = [a["data"]["details"] for a in answers]
        self.assertEqual(len({d["id"] for d in details}), 3)
        self.assertEqual([d["status"] for d in details], ["queued", "waiting", "waiting"])
        self.assertEqual([d.get("position") for d in details[1:]], [1, 2])
        self.assertTrue(all("error" not in a["data"] for a in answers))
        self.assertEqual(self.prompts(), 1)
        polled = self.call("continuo_video_poll", {"id": details[2]["id"], "expected_project_id": None})
        self.assertTrue(polled["ok"], polled)
        self.assertEqual((polled["data"]["details"]["status"], polled["data"]["details"]["position"]), ("waiting", 2))
        cancelled = self.call("continuo_video_cancel", {"id": details[1]["id"], "expected_project_id": None})
        self.assertTrue(cancelled["ok"], cancelled)
        self.assertEqual(cancelled["data"]["details"]["status"], "cancelled")
        jobs = {job["job_id"]: job for job in self.agent_jobs()}
        self.assertEqual((jobs[details[2]["id"]]["raw_state"], jobs[details[2]["id"]]["position"]), ("waiting", 1))
        self.assertEqual(jobs[details[1]["id"]]["state"], "cancelled")
        self.assertEqual(jobs[details[0]["id"]]["state"], "queued")
        # the line runs on: take 1 ends, take 3 starts under its id, take 2 never runs
        self.end(details[0]["id"])
        self.assertTrue(self.step())
        self.assertEqual(self.prompts(), 2)
        self.assertEqual(self.ledger(details[2]["id"]).client_request_id, "cr-agent-3")
        self.assertEqual(self.call("continuo_video_poll", {"id": details[2]["id"], "expected_project_id": None})["data"]["details"]["status"], "queued")

    def test_an_agent_retry_of_a_waiting_take_answers_the_same_id(self) -> None:
        self.agent_submit("cr-agent-1", 1)
        first = self.agent_submit("cr-agent-2", 2)
        again = self.agent_submit("cr-agent-2", 2)
        self.assertEqual(again["data"]["details"]["id"], first["data"]["details"]["id"])
        self.assertEqual(self.api._vq_count(), 1)

    def test_agent_texts_say_waiting_position_and_the_bound(self) -> None:  # study test 17
        texts = {name: description for name, _method, _path, description in self.tools.ROUTE_TOOLS}
        submit = texts["continuo_video_submit"]
        for words in ("not refused provider_busy", "status waiting", "position (1 = next)", "by themselves",
                      "no page open", "At most 200", "queue_full", "request_id_conflict", "Do not wait and resubmit"):
            self.assertIn(words, submit)
        self.assertIn("status waiting", texts["continuo_video_poll"])
        self.assertIn("waiting is not finished", texts["continuo_video_poll"])
        self.assertIn("never runs", texts["continuo_video_cancel"])
        jobs_list = texts["continuo_jobs_list"]
        self.assertIn("raw_state waiting and position", jobs_list)
        self.assertIn("collect.failed", jobs_list)  # what the list said about bring-home failures stays
        self.assertIn("collect_error", jobs_list)
        schemas = self.tools.schemas_for(self.api)
        self.assertEqual(schemas["continuo_video_submit"]["description"], submit)
    # --- A6 (FRM-024) ---------------------------------------------------------------------------------------------
    def test_a_refused_agent_submit_lists_as_hermes(self) -> None:
        self.agent_submit("cr-agent-1", 1)
        with mock.patch.object(self.api, "VIDEO_LINE_MAX", 1):
            self.agent_submit("cr-agent-2", 2)
            refused = self.agent_submit("cr-agent-3", 3)
        self.assertFalse(refused["ok"])
        self.assertEqual(refused["data"]["reason_code"], "queue_full")
        rows = [job for job in self.agent_jobs() if job["state"] == "refused"]
        self.assertEqual([(job["reason_code"], job["by"]) for job in rows], [("queue_full", "hermes")])
        mixed = [job["by"] for job in self.agent_jobs() if job["state"] != "refused"]
        self.assertEqual(set(mixed), {"hermes"})

    def test_a_line_take_hermes_sent_that_fails_at_start_lists_as_hermes(self) -> None:
        out = Path(self.temp_dir.name) / "agent-out"
        out.mkdir()
        first = self.agent_submit("cr-agent-1", 1)
        waiting = self.agent_submit("cr-agent-2", 2, save_to=str(out), requested_basename="b.mp4",
                                    approved_roots=[self.temp_dir.name])
        self.assertEqual(waiting["data"]["details"]["status"], "waiting", waiting)
        out.rmdir()
        self.end(first["data"]["details"]["id"])
        self.assertEqual(self.api._FILM_CALLER.get(), "artist")  # the starter's own context is the artist's ...
        self.assertTrue(self.step())  # ... yet the take it starts is Hermes'
        job = next(j for j in self.agent_jobs() if j["job_id"] == waiting["data"]["details"]["id"])
        self.assertEqual((job["state"], job["by"]), ("failed", "hermes"))
        polled = self.call("continuo_video_poll", {"id": waiting["data"]["details"]["id"], "expected_project_id": None})
        self.assertFalse(polled["ok"])  # a take that could not start is a failed answer
        self.assertTrue(polled["data"]["reason_text"])

    def test_a_line_take_hermes_sent_that_starts_lists_as_hermes_and_the_artists_as_artist(self) -> None:
        first = self.agent_submit("cr-agent-1", 1)
        hermes_take = self.agent_submit("cr-agent-2", 2)["data"]["details"]["id"]
        artist_take = self.submit("cr-page-3", seed=3)["details"]["id"]  # the page's Generate (no agent call)
        for _ in range(2):
            self.end(self.api._comfy_store().active_rows("comfyui-local")[0].studio_job_id)
            self.assertTrue(self.step())
        jobs = {job["job_id"]: job["by"] for job in self.agent_jobs()}
        self.assertEqual((jobs[first["data"]["details"]["id"]], jobs[hermes_take], jobs[artist_take]),
                         ("hermes", "hermes", "artist"))

    def test_the_starter_submits_as_the_takes_sender(self) -> None:
        """T6: the submit path (folder narrowing, notes) runs under the take's recorded author, not the thread's default."""
        seen: dict[str, str] = {}
        below = self.api._v4_submit_route_before_line

        async def watching(request):
            seen[request.client_request_id] = self.api._FILM_CALLER.get()
            return await below(request)
        self.agent_submit("cr-agent-1", 1)
        self.agent_submit("cr-agent-2", 2)
        self.submit("cr-page-3", seed=3)
        with mock.patch.object(self.api, "_v4_submit_route_before_line", watching):
            for _ in range(2):
                self.end(self.api._comfy_store().active_rows("comfyui-local")[0].studio_job_id)
                self.assertTrue(self.step())
        self.assertEqual(seen, {"cr-agent-2": "hermes", "cr-page-3": "artist"})
        self.assertEqual(self.api._FILM_CALLER.get(), "artist")
