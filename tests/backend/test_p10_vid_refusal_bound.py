"""Lane p10-vid item 1 (VID-116): a refused OUT names its bound, for Hermes as for the hand, before any job row.

The page refuses an OUT inside the held window before Generate and names the bound ("Extend Take 2: OUT must be at
00:00:02:06 or later", ``src/shoot/continuation/window-rule.js`` ``windowBound``). Hermes calls the same ``/submit``;
its refusal must carry the same bound as frame and timecode of the take, with the reason code unchanged
(``source_frame_out_of_range``), and it must come before the ledger: no job row, no upload, nothing sent.

The bound is checked against the committed fixture ``checks/fixtures/h3-window-rule.json`` (the page's rule is proven
equal to it by page-live ``P9Video``): for EVERY refused frame of every case, the message's bound = the page's bound
(Extend: the earliest accepted frame, Prepend: the latest).
"""

from __future__ import annotations

import json
import re
import sqlite3
import unittest
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_h3_continuation import EXT, PRE, ContinuationRouteTests, _args

FIXTURE = repository_root() / "checks" / "fixtures" / "h3-window-rule.json"
BOUND = re.compile(r"^(Extend|Prepend) needs OUT at frame (\d+) \((\d\d:\d\d:\d\d:\d\d)\) or (later|earlier)$")


def page_bound(case: dict) -> int | None:
    """windowBound of window-rule.js, read from the fixture: Extend = first accepted frame, Prepend = last."""
    accepted = [frame for frame, window in enumerate(case["window"]) if window is not None]
    if not accepted:
        return None
    return accepted[0] if case["side"] == "tail" else accepted[-1]


def timecode(frame: int, fps: int) -> str:
    seconds = frame // fps
    return f"{seconds // 3600:02d}:{(seconds % 3600) // 60:02d}:{seconds % 60:02d}:{frame % fps:02d}"


class RefusalBoundModuleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.x = load_repository_plugin_api()._h3x_module
        cls.fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def test_every_refused_frame_names_the_pages_bound(self) -> None:
        checked = 0
        for case in self.fixture["cases"]:
            bound = page_bound(case)
            facts = {"pinned_head_frames": case["head"], "pinned_tail_frames": case["tail"],
                     "delivered_frames": case["delivered"], "fps": 24}
            for frame, window in enumerate(case["window"]):
                if window is not None:
                    continue
                with self.subTest(case={k: case[k] for k in ("side", "head", "tail", "delivered")}, frame=frame):
                    with self.assertRaises(self.x.H3ContinuationError) as caught:
                        self.x.window_for(facts, case["side"], frame)
                    self.assertEqual(caught.exception.reason_code, "source_frame_out_of_range")
                    match = BOUND.match(str(caught.exception))
                    self.assertIsNotNone(match, str(caught.exception))
                    want = ("Extend", "later") if case["side"] == "tail" else ("Prepend", "earlier")
                    self.assertEqual((match.group(1), match.group(4)), want)
                    self.assertEqual(int(match.group(2)), bound)
                    self.assertEqual(match.group(3), timecode(bound, 24))
                    checked += 1
        # every null of the committed fixture (840 refused frames over 24 cases) was checked
        self.assertEqual(checked, sum(window is None for case in self.fixture["cases"] for window in case["window"]))
        self.assertEqual(checked, 840)

    def test_the_tasks_example_take_two_extend_from_frame_40(self) -> None:
        # Take 2 of the bench: an Extend child (35 held head frames), 124 delivered at 24 fps: earliest OUT 54
        facts = {"pinned_head_frames": 35, "pinned_tail_frames": 0, "delivered_frames": 124, "fps": 24}
        with self.assertRaises(self.x.H3ContinuationError) as caught:
            self.x.window_for(facts, "tail", 40)
        self.assertEqual(str(caught.exception), "Extend needs OUT at frame 54 (00:00:02:06) or later")
        self.assertEqual(caught.exception.reason_code, "source_frame_out_of_range")
        root = {"pinned_head_frames": 0, "pinned_tail_frames": 0, "delivered_frames": 124, "fps": 24}
        with self.assertRaises(self.x.H3ContinuationError) as caught:
            self.x.window_for(root, "head", 100)
        self.assertEqual(str(caught.exception), "Prepend needs OUT at frame 85 (00:00:03:13) or earlier")

    def test_the_frame_rate_of_the_take_writes_the_timecode(self) -> None:
        facts = {"pinned_head_frames": 35, "pinned_tail_frames": 0, "delivered_frames": 124, "fps": 30}
        with self.assertRaises(self.x.H3ContinuationError) as caught:
            self.x.window_for(facts, "tail", 40)
        self.assertEqual(str(caught.exception), "Extend needs OUT at frame 54 (00:00:01:24) or later")

    def test_a_take_without_any_room_keeps_the_plain_refusal(self) -> None:
        facts = {"pinned_head_frames": 0, "pinned_tail_frames": 0, "delivered_frames": 30, "fps": 24}
        with self.assertRaises(self.x.H3ContinuationError) as caught:
            self.x.window_for(facts, "tail", 10)
        self.assertEqual(str(caught.exception), self.x.SOURCE_FRAME_MESSAGE)
        self.assertEqual(caught.exception.reason_code, "source_frame_out_of_range")


class RefusalBoundRouteTests(ContinuationRouteTests):
    """/submit as Hermes calls it (continuo_video_submit is a route tool on /submit): the bound, and no job row."""

    def rows(self) -> tuple[int, int]:
        """(ledger rows, listed refused jobs): continuo_jobs_list lists both for the scope (scratch here)."""
        connection = sqlite3.connect(self.api._comfy_store().path)
        try:
            ledger = connection.execute("SELECT COUNT(*) FROM studio_jobs").fetchone()[0]
        finally:
            connection.close()
        return ledger, len(self.api._job_refusals_for_scope(None, 100))

    def test_a_refused_out_leaves_no_failed_job_in_the_list(self) -> None:
        self.assertEqual(self.rows(), (0, 0))
        result = self.submit(EXT, _args(source=str(self.takes["a"]), source_frame=20), "cr-p10-list")
        self.assertEqual(result["reason_code"], "source_frame_out_of_range")
        self.assertEqual(self.rows(), (0, 0))

    def test_hermes_extend_inside_the_held_window_names_the_bound_and_leaves_no_job(self) -> None:
        # the fake takes are root takes with 141 delivered frames at 24 fps: Extend's earliest OUT is 38
        before = self.rows()
        self.assertEqual(before, (0, 0))
        store = self.api._comfy_store()
        with mock.patch.object(store, "create_or_get_v4", wraps=store.create_or_get_v4) as create:
            result = self.submit(EXT, _args(source=str(self.takes["a"]), source_frame=20), "cr-p10-ext")
            create.assert_not_called()
        self.assertEqual(result, {"error": "Generation submission failed: Extend needs OUT at frame 38 (00:00:01:14) or later",
                                  "reason_code": "source_frame_out_of_range",
                                  "reason_text": "Extend needs OUT at frame 38 (00:00:01:14) or later"})
        self.assertEqual(self.rows(), before)
        self.assertEqual((self.uploads, self.client.submit_bodies), ([], []))

    def test_hermes_prepend_past_the_bound_names_the_bound_and_leaves_no_job(self) -> None:
        before = self.rows()
        result = self.submit(PRE, _args(source=str(self.takes["a"]), source_frame=130), "cr-p10-pre")
        self.assertEqual(result, {"error": "Generation submission failed: Prepend needs OUT at frame 102 (00:00:04:06) or earlier",
                                  "reason_code": "source_frame_out_of_range",
                                  "reason_text": "Prepend needs OUT at frame 102 (00:00:04:06) or earlier"})
        self.assertEqual(self.rows(), before)
        self.assertEqual((self.uploads, self.client.submit_bodies), ([], []))


del ContinuationRouteTests  # run the inherited base tests only in their own file

if __name__ == "__main__":
    unittest.main()
