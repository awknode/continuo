"""Lane w47-q1 item 2 (w46 review #4): FIFO across processes. Two OS processes on one line store never start two takes:
the oldest waiting take is claimed in one guarded statement (only one take per engine connection can be starting),
the loser answers nothing and sends nothing, and a direct submit while takes wait joins the line.

Each child is a real Python process with its own plugin copy and fake engine; parent and children share the temp line
store (and, for the starter case, the temp ledger). Barriers are files; nothing reaches ComfyUI.
"""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.path.insert(0, os.getcwd())
from tests.backend.test_w46_queue_video_line import LineFixture, LineRouteFixture, _entry  # noqa: E402


def _run_children(case, mode, barrier, *extra):
    children = [subprocess.Popen([sys.executable, __file__, mode, str(barrier), str(n), *map(str, extra)],
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=os.getcwd())
                for n in (1, 2)]
    try:
        deadline = time.monotonic() + 120
        while not all((barrier / f'ready-{n}').exists() for n in (1, 2)):
            for child in children:
                if child.poll() is not None:
                    case.fail(f'child ended early: {child.communicate()[1][-2000:]}')
            case.assertLess(time.monotonic(), deadline, 'children did not reach the barrier')
            time.sleep(.05)
        (barrier / 'go').touch()
        results = []
        for child in children:
            out, err = child.communicate(timeout=120)
            case.assertEqual(child.returncode, 0, err[-3000:])
            results.append(json.loads(out.strip().splitlines()[-1]))
        return results
    finally:
        for child in children:
            if child.poll() is None:
                child.kill()
                child.wait()


class TestTwoProcessClaims(LineFixture):
    def test_only_the_oldest_is_claimed_across_two_processes(self):
        for n in (1, 2):
            self.api._vq_admit(_entry(n))
        barrier = self.api._vq_path().parent / 'claim-barrier'
        barrier.mkdir()
        results = _run_children(self, 'claim', barrier, self.api._vq_path())
        self.assertEqual(sorted(results, key=str), sorted([_entry(1)['studio_job_id'], None], key=str))
        self.assertEqual(self.api._vq_get(_entry(1)['studio_job_id'])['state'], 'starting')
        self.assertEqual(self.api._vq_get(_entry(2)['studio_job_id'])['state'], 'waiting')

    def test_a_second_claim_waits_while_one_take_is_starting(self):
        for n in (1, 2):
            self.api._vq_admit(_entry(n))
        first = self.api._vq_claim('1:1')
        self.assertEqual(first['studio_job_id'], _entry(1)['studio_job_id'])
        self.assertIsNone(self.api._vq_claim('2:2'))  # the next take waits for the first to leave 'starting'
        self.assertTrue(self.api._vq_finish(first['studio_job_id'], 'started', claim=first))
        self.assertEqual(self.api._vq_claim('2:2')['studio_job_id'], _entry(2)['studio_job_id'])

    def test_the_store_itself_refuses_a_second_starting_take(self):
        for n in (1, 2):
            self.api._vq_admit(_entry(n))
        self.api._vq_claim('1:1')
        with self.assertRaises(Exception) as caught:  # any writer, even one that skips the guarded claim
            self.api._vq_write("UPDATE video_line SET state = 'starting' WHERE studio_job_id = ?", (_entry(2)['studio_job_id'],))
        self.assertIn('UNIQUE', str(caught.exception).upper())


class TestTwoProcessStarters(LineRouteFixture):
    def test_only_the_claim_winner_submits_and_the_oldest_starts(self):
        a = self.submit('cr-a')
        b = self.submit('cr-b', seed=2)
        c = self.submit('cr-c', seed=3)
        self.end(a['details']['id'])
        barrier = Path(self.temp_dir.name) / 'step-barrier'
        barrier.mkdir()
        results = _run_children(self, 'step', barrier, self.api._vq_path(), self.api._comfy_store().path)
        self.assertEqual(sum(r['submits'] for r in results), 1, results)  # the loser sent nothing at all
        self.assertEqual(sorted(r['prompts'] for r in results), [0, 1], results)
        self.assertEqual(self.ledger(b['details']['id']).client_request_id, 'cr-b')
        self.assertEqual(self.api._vq_get(b['details']['id'])['state'], 'started')
        row = self.api._vq_get(c['details']['id'])
        self.assertEqual((row['state'], row['position']), ('waiting', 1))

    def test_a_direct_submit_while_takes_wait_joins_the_line(self):
        a = self.submit('cr-a')
        b = self.submit('cr-b', seed=2)
        self.end(a['details']['id'])  # the engine is free, but b still waits
        d = self.submit('cr-d', seed=4)
        self.assertEqual((d['details']['status'], d['details']['position']), ('waiting', 2), d)
        self.assertEqual(self.prompts(), 1)
        self.assertTrue(self.step())
        self.assertEqual(self.ledger(b['details']['id']).client_request_id, 'cr-b')


def _wait_go(barrier, number):
    (barrier / f'ready-{number}').touch()
    deadline = time.monotonic() + 120
    while not (barrier / 'go').exists():
        if time.monotonic() > deadline:
            raise RuntimeError('barrier timed out')
        time.sleep(.02)


def child_main():
    mode, barrier, number = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    line_path = Path(sys.argv[4])
    LineFixture.setUpClass()
    fixture = LineFixture('run')
    fixture.setUp()
    api = fixture.api
    try:
        api._vq_path = lambda: line_path
        if mode == 'claim':
            _wait_go(barrier, number)
            row = api._vq_claim('child-' + number)
            print(json.dumps(row['studio_job_id'] if row else None))
            return
        api._comfy_job_store.close()
        api._comfy_job_store = api._comfy_job_store_module.JobStore(Path(sys.argv[5]))
        submits = []
        fake = fixture.fake_client

        async def own_ids(prompt, *, client_id=None, extra_data=None):  # prompt ids unique across the processes
            fake.submit_result = {'prompt_id': f'comfy-child{number}-{len(fake.submit_bodies) + 1}', 'number': 1,
                                  'node_errors': []}
            return await type(fake).submit(fake, prompt, client_id=client_id, extra_data=extra_data)
        fake.submit = own_ids
        original_submit = api._v4_submit_route

        async def counted(request):
            submits.append(request.client_request_id)
            return await original_submit(request)
        api._v4_submit_route = counted
        original_claim = api._vq_claim

        def claim_then_meet(owner, *args, **kwargs):
            row = original_claim(owner, *args, **kwargs)
            (barrier / f'claimed-{number}').touch()  # both starters have claimed (or lost) before either submits
            deadline = time.monotonic() + 20
            while not all((barrier / f'claimed-{n}').exists() for n in (1, 2)) and time.monotonic() < deadline:
                time.sleep(.02)
            return row
        api._vq_claim = claim_then_meet
        _wait_go(barrier, number)
        asyncio.run(api._vq_step())
        print(json.dumps({'submits': len(submits), 'prompts': len(fixture.fake_client.submit_bodies)}))
    finally:
        fixture.doCleanups()
        fixture.tearDown()


if __name__ == '__main__':
    child_main()
