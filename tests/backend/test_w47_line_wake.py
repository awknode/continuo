"""A wake during the worker's final step must not be lost."""
import threading
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineFixture


class WakeRaceTests(LineFixture):
    def test_wake_during_empty_step_runs_another_step(self):
        observed = threading.Event()
        steps = []

        async def step():
            steps.append(1)
            if len(steps) == 1:
                self.api._vq_wake()
            else:
                observed.set()
            return False

        with mock.patch.object(self.api, "_vq_step", step):
            self.api._vq_wake()
            self.assertTrue(observed.wait(3), "a wake during exit must run another step")
            self.api._vq_stop()
        self.assertEqual(len(steps), 2)
