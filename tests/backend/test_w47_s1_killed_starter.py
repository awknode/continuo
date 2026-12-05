"""Lane w47-s1: one real subprocess kill at the before-ledger seam (invariants 1 and 2).

A child Python process claims a waiting take as its own starter (its own owner token), crosses into the submit and
blocks inside the ledger-insert seam (_vq_fenced_insert, before the ledger row). The parent kills it with
Popen.kill() and recovers. Two runs: with a cancel asked while the child held the take (the cancel is settled, nothing
is ever sent) and without (the take restarts exactly once in the parent). Real line store and temp ledger shared by
both processes; fake engine; nothing reaches ComfyUI.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.path.insert(0, os.getcwd())
from tests.backend.test_w46_queue_video_line import LineRouteFixture  # noqa: E402


def _wait_for(path, child, seconds=120):
    deadline = time.monotonic() + seconds
    while not path.exists():
        if child.poll() is not None or time.monotonic() > deadline:
            return False
        time.sleep(.02)
    return True


class TestKilledStarter(LineRouteFixture):
    def run_killed_child(self, crid_prefix):
        a = self.submit(f'{crid_prefix}-a')
        b = self.submit(f'{crid_prefix}-b', seed=2)
        self.end(a['details']['id'])
        barrier = Path(self.temp_dir.name) / f'kill-{crid_prefix}'
        barrier.mkdir()
        child = subprocess.Popen([sys.executable, __file__, str(barrier), str(self.api._vq_path()),
                                  str(self.api._comfy_store().path)], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True, cwd=os.getcwd())
        try:
            reached = _wait_for(barrier / 'at-seam', child)
            self.assertTrue(reached, child.stderr.read()[-3000:] if child.poll() is not None else 'child never reached the seam')
            token = (barrier / 'at-seam').read_text(encoding='utf-8')
            row = self.api._vq_get(b['details']['id'])
            self.assertEqual((row['state'], row['owner'], row['submit_started']), ('starting', token, 1))
            return b['details']['id'], child
        except BaseException:
            child.kill()
            child.communicate(timeout=60)
            raise

    def kill(self, child):
        child.kill()  # a real kill: no finally, no cleanup in the child
        child.communicate(timeout=60)
        self.assertNotEqual(child.returncode, 0)

    def test_killed_before_the_ledger_with_a_cancel_is_settled_and_never_sent(self):
        job, child = self.run_killed_child('kill-c')
        prompts = self.prompts()
        self.assertTrue(self.api._vq_cancel_intent(job))  # the take was on its way: the intent is kept (1)
        self.assertEqual(self.api._vq_get(job)['cancel_requested'], 1)
        self.kill(child)
        self.api._vq_recover()  # the real owner check: the child's token names a dead process
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested'], row['reason_code']), ('removed', 2, 'cancelled'))
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(job)
        self.assertFalse(self.step())
        self.assertEqual(self.prompts(), prompts)

    def test_killed_before_the_ledger_without_a_cancel_restarts_exactly_once(self):
        job, child = self.run_killed_child('kill-r')
        prompts = self.prompts()
        self.kill(child)
        self.api._vq_recover()
        self.assertEqual(self.api._vq_get(job)['state'], 'waiting')
        self.assertTrue(self.step())
        self.assertEqual(self.ledger(job).client_request_id, 'kill-r-b')
        self.assertEqual(self.api._vq_get(job)['state'], 'started')
        self.assertEqual(self.prompts(), prompts + 1)
        rows = self.api._comfy_store().active_rows('comfyui-local')
        self.assertEqual([r.studio_job_id for r in rows], [job])


def child_main():
    barrier, line_path, ledger_path = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    LineRouteFixture.setUpClass()
    fixture = LineRouteFixture('run')
    fixture.setUp()
    api = fixture.api
    api._vq_path = lambda: line_path
    api._comfy_job_store.close()
    api._comfy_job_store = api._comfy_job_store_module.JobStore(ledger_path)

    def block(_crid, _insert):  # the before-ledger seam: the claim is held, the ledger row not yet written
        (barrier / 'at-seam').write_text(api._vq_owner_token(), encoding='utf-8')
        time.sleep(600)
        raise SystemExit(3)
    api._vq_fenced_insert = block
    import asyncio
    asyncio.run(api._vq_step())
    print(json.dumps({'unexpected': 'the step returned'}))


if __name__ == '__main__':
    child_main()
