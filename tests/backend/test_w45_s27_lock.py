import asyncio
import sys
import threading
from unittest import mock
from tests.backend import test_image_ready_collect as rc

class TestRetryLock(rc.ReadyCollectTests):
    def test_retry_snapshot_races_other_loop(self):
        job_id = self.rendered_not_collected(self.project_scope)
        retries = self.api._READY_COLLECT_LAST_TRY
        retries.update({'x': self.now[0], 'y': self.now[0], 'z': self.now[0]})
        trigger, done = threading.Event(), threading.Event()
        errors = []
        async def status(_):
            done.set()
            return None
        def writer():
            try:
                if trigger.wait(10):
                    asyncio.run(self.api._collect_owned_ready_image_jobs(self.project_scope))
            except BaseException as exc:
                errors.append(repr(exc))
                done.set()
        coordinator = self.handoff(self.project_scope).producer_coordinator()
        patch = mock.patch.object(coordinator, 'status', status); patch.start()
        thread = threading.Thread(target=writer); thread.start()
        seen = [0]
        def trace(frame, event, arg):
            if event == 'line' and frame.f_code.co_name == '<genexpr>' and frame.f_code.co_filename.endswith('jobs_1.py'):
                seen[0] += 1
                if seen[0] == 2:
                    trigger.set(); done.wait(0.5)
            return trace
        try:
            sys.settrace(trace)
            try:
                asyncio.run(self.api._collect_owned_ready_image_jobs(self.project_scope))
            except RuntimeError as exc:
                errors.append(repr(exc))
        finally:
            sys.settrace(None); trigger.set(); thread.join(15); patch.stop()
        assert not thread.is_alive() and seen[0] >= 2 and not errors and job_id in retries, errors


for _name in dir(rc.ReadyCollectTests):
    if _name.startswith("test_") and _name not in TestRetryLock.__dict__:
        setattr(TestRetryLock, _name, None)
