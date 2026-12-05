"""Lane w47-r1 item 2 (cr48 M1): strict order. A direct /submit and the line's claim take the same authority.

One write transaction on the line store decides a direct submit: when any take waits or is being started (or the
engine runs one), the direct submit joins the line behind it; otherwise it is recorded as the one starting take and
submits. The two-process test forces the reviewer's interleaving: take B decided "wait" while A still ran; A ended;
take D then came in directly from another process before B's row was written. B is older and must start first.
The same-process test closes the gap between a claim's return and the starter marking it its own: recovery in the
same process never takes back a live claim. Real child processes, fake engine; nothing reaches ComfyUI.
"""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.path.insert(0, os.getcwd())
from tests.backend.test_w46_queue_video_line import LineRouteFixture  # noqa: E402


def _wait_for(path, seconds=60):
    deadline = time.monotonic() + seconds
    while not path.exists():
        if time.monotonic() > deadline:
            return False
        time.sleep(.02)
    return True


class TestDirectSubmitAgainstTheLine(LineRouteFixture):
    def test_an_older_take_decided_waiting_starts_before_a_later_direct_submit(self):
        a = self.submit('cr-a')  # A runs on the engine
        barrier = Path(self.temp_dir.name) / 'order-barrier'
        barrier.mkdir()
        args = [str(barrier), str(self.api._vq_path()), str(self.api._comfy_store().path)]
        b_child = subprocess.Popen([sys.executable, __file__, 'b', *args], stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True, cwd=os.getcwd())
        d_child = None
        try:
            self.assertTrue(_wait_for(barrier / 'b-decided', 120), b_child.stderr.read() if b_child.poll() is not None else 'B never decided')
            self.end(a['details']['id'])  # A ends while B's decision is not yet written down
            d_child = subprocess.Popen([sys.executable, __file__, 'd', *args], stdout=subprocess.PIPE,
                                       stderr=subprocess.PIPE, text=True, cwd=os.getcwd())
            outs = {}
            for name, child in (('b', b_child), ('d', d_child)):
                out, err = child.communicate(timeout=180)
                self.assertEqual(child.returncode, 0, err[-3000:])
                outs[name] = json.loads(out.strip().splitlines()[-1])
        finally:
            for child in (b_child, d_child):
                if child is not None and child.poll() is None:
                    child.kill()
                    child.wait()
        b_id, d_id = outs['b']['details']['id'], outs['d']['details']['id']
        # Whatever already ran: the older take B starts before D.
        while self.api._vq_count() or self.api._comfy_store().active_rows('comfyui-local'):
            if not self.step():
                break
            for row in self.api._comfy_store().active_rows('comfyui-local'):
                if row.studio_job_id in (b_id, d_id):
                    self.end(row.studio_job_id)
        b_row, d_row = self.ledger(b_id), self.ledger(d_id)
        self.assertLess(b_row.created_at, d_row.created_at, (outs, b_row.created_at, d_row.created_at))

    def test_a_direct_submit_while_a_take_is_starting_joins_the_line(self):
        a = self.submit('cr-s-a')
        b = self.submit('cr-s-b', seed=2)
        self.end(a['details']['id'])
        claim = self.api._vq_claim('888888:1')  # another process's starter holds B
        self.assertEqual(claim['studio_job_id'], b['details']['id'])
        d = self.submit('cr-s-d', seed=4)
        self.assertEqual((d['details']['status'], d['details']['position']), ('waiting', 2), d)
        self.assertEqual(self.prompts(), 1)


class TestSameProcessClaimGap(LineRouteFixture):
    def test_recovery_in_the_same_process_never_takes_back_a_live_claim(self):
        a = self.submit('cr-g-a')
        b = self.submit('cr-g-b', seed=2)
        self.end(a['details']['id'])
        original = self.api._vq_claim
        seen = []

        def claim_then_recover(owner, *args, **kwargs):
            row = original(owner, *args, **kwargs)
            # Another thread of this process recovers right after the claim returned.
            seen.append(self.api._vq_recover(ledger_has=lambda _crid: False))
            return row
        self.api._vq_claim = claim_then_recover
        try:
            self.assertTrue(self.step())
        finally:
            self.api._vq_claim = original
        self.assertEqual(seen, [[]])  # nothing was taken back
        self.assertEqual(self.ledger(b['details']['id']).client_request_id, 'cr-g-b')
        self.assertEqual(self.api._vq_get(b['details']['id'])['state'], 'started')
        self.assertEqual(self.prompts(), 2)


def child_main():
    role, barrier, line_path, ledger_path = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
    LineRouteFixture.setUpClass()
    fixture = LineRouteFixture('run')
    fixture.setUp()
    api = fixture.api
    try:
        api._vq_path = lambda: line_path
        api._comfy_job_store.close()
        api._comfy_job_store = api._comfy_job_store_module.JobStore(ledger_path)
        fake = fixture.fake_client

        async def own_ids(prompt, *, client_id=None, extra_data=None):
            fake.submit_result = {'prompt_id': f'comfy-{role}-{len(fake.submit_bodies) + 1}', 'number': 1, 'node_errors': []}
            return await type(fake).submit(fake, prompt, client_id=client_id, extra_data=extra_data)
        fake.submit = own_ids
        if role == 'b':
            store = api._comfy_job_store
            original = store.active_rows
            held = []

            def look_then_hold(connection_id):
                rows = original(connection_id)
                if not held:  # B's one decision: the engine runs A, so B waits ...
                    held.append(1)
                    (barrier / 'b-decided').touch()
                    _wait_for(barrier / 'd-entering', 120)  # ... and D comes in now:
                    _wait_for(barrier / 'd-done', 4)  # it either passes (no common authority) or waits for B
                return rows
            store.active_rows = look_then_hold
            answer = fixture.submit('cr-b', seed=2)
        else:
            (barrier / 'd-entering').touch()
            answer = fixture.submit('cr-d', seed=4)
            (barrier / 'd-done').touch()
        print(json.dumps(answer))
    finally:
        fixture.doCleanups()
        fixture.tearDown()


if __name__ == '__main__':
    child_main()
