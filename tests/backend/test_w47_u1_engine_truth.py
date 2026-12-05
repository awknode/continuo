"""Lane w47-u1: the take line on 'the engine is the truth' (cold review r8: H11, H12, H13).

The two cr5 probes are rewritten here to assert the CORRECT outcome. Real temp ledger and line store,
fake engine only (nothing reaches ComfyUI). Clocks are injected or rows aged; no test waits for a real deadline. The
child-process tests start their own Python children, share a file-backed fake engine with them, and kill only them.
"""
import asyncio
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading
import time
from unittest import mock

sys.path.insert(0, os.getcwd())
from tests.backend.test_w46_queue_video_line import LineRouteFixture, _ARGS  # noqa: E402
from tests.backend.test_w47_t1_take_line_seams import _T1, ALIVE  # noqa: E402


class FileEngine:
    """A fake ComfyUI whose queue lives in a file, so a child process and this one see the same engine."""

    def __init__(self, path: Path) -> None:
        self.path = path
        if not path.exists():
            path.write_text(json.dumps({'pending': [], 'cancelled': [], 'n': 0}), encoding='utf-8')

    def read(self):
        return json.loads(self.path.read_text(encoding='utf-8'))

    def write(self, data):
        tmp = self.path.with_suffix('.tmp')
        tmp.write_text(json.dumps(data), encoding='utf-8')
        os.replace(tmp, self.path)

    def install(self, client):
        async def submit(prompt, *, client_id=None, extra_data=None):
            client.submit_bodies.append({'prompt': prompt, 'client_id': client_id, 'extra_data': extra_data})
            data = self.read()
            data['n'] += 1
            prompt_id = f"comfy-file-{os.getpid()}-{data['n']}"
            data['pending'].append([data['n'], prompt_id, {}, extra_data, []])
            self.write(data)
            return {'prompt_id': prompt_id, 'number': data['n'], 'node_errors': []}

        async def queue():
            client.calls.append(('queue',))
            return {'queue_running': [], 'queue_pending': self.read()['pending']}

        async def recent_history(max_items=None):
            return {}

        async def cancel_prompt(prompt_id):
            client.calls.append(('cancel_prompt', prompt_id))
            data = self.read()
            data['cancelled'].append(prompt_id)
            data['pending'] = [item for item in data['pending'] if item[1] != prompt_id]
            self.write(data)
            return {'cancelled': True}
        client.submit, client.queue, client.recent_history, client.cancel_prompt = submit, queue, recent_history, cancel_prompt


class _U1(_T1):
    def setUp(self):
        super().setUp()
        getattr(self.api, '_VQ_TOMB_STATE', {})['looked'] = 0.0  # absent at the base: the tests then fail on behaviour

    def poll_aged(self, job):
        """The real poll route as another process (empty in-flight set), the ledger row aged past the limit; the
        marker lookup asks the fake engine for real."""
        record = self.ledger(job)
        with mock.patch.object(self.api.time, 'time', return_value=record.updated_at + 301), \
                mock.patch.object(self.api, '_V4_SUBMITS_IN_FLIGHT', set()):
            return asyncio.run(self.api._poll_route_before_line(self.api.PollRequest(id=job, expected_project_id=None)))

    def tomb(self, crid):
        get = getattr(self.api, '_vq_tomb_get', None)  # the base has no tombstones: None (the assert fails there)
        return get(crid) if get else None

    def cause(self, job):
        return self.api._job_causes_read([job]).get(job, '')

    def held_after_cas(self):
        """Block the sender synchronously at the provider entry, AFTER the send CAS (the cr5 post-CAS seam)."""
        entered, release = threading.Event(), threading.Event()
        original = self.api._comfy_provider_module.comfy_submit_v4

        async def stuck(**kwargs):
            entered.set()
            release.wait(30)  # synchronous: the event loop (and any wait_for timer on it) is blocked too
            return await original(**kwargs)
        return entered, release, mock.patch.object(self.api._comfy_provider_module, 'comfy_submit_v4', stuck)


# --- H11 a: a late send is caught by its own sender ---------------------------------------------------------------------
class TestH11LateSendCaught(_U1):
    def test_cr5_post_cas_hang_corrected_the_late_prompt_is_cancelled_on_the_engine(self):
        """cr5/test_post_cas_hang.py, same steps, correct outcome: the sender is blocked after its CAS past the scaled
        0.2 s bound (still alive); another process gives the row up (marker not found, aged past 300 s): failed with
        a tombstone; released, the sender POSTs, its conditional bind fails and it cancels its own prompt at once."""
        job = self.second_on_the_line('u1pc')
        before = self.prompts()
        entered, release, patcher = self.held_after_cas()
        results = []
        with patcher, mock.patch.object(self.api, 'V4_LOCAL_SUBMIT_TIMEOUT_SECONDS', .2):
            t = threading.Thread(target=lambda: results.append(self.step()), daemon=True)
            t.start()
            try:
                self.assertTrue(entered.wait(20))
                time.sleep(.6)
                self.assertTrue(t.is_alive(), 'the sender is held (a timer cannot prove it dead)')
                self.assertEqual(self.ledger_state(job), ('queued', None))
                self.poll_as_other_process(job)
                self.assertEqual(self.ledger_state(job), ('failed', None))
                self.assertIsNotNone(self.tomb(self.ledger(job).client_request_id), 'give-up without tombstone')
            finally:
                release.set()
                t.join(25)
        self.assertFalse(t.is_alive())
        late = f'comfy-p-{before + 1}'
        print('POST_CAS_CORRECTED: ledger=', self.ledger_state(job), 'prompts_delta=', self.prompts() - before,
              'cancels=', [c for c in self.fake_client.calls if c[0] == 'cancel_prompt'])
        self.assertEqual(self.prompts(), before + 1)  # the late POST happened (it cannot be fenced) ...
        self.assertIn(('cancel_prompt', late), self.fake_client.calls)  # ... and was undone on the engine at once
        self.assertEqual(self.ledger_state(job), ('failed', None))
        self.assertIn('late copy of this take reached ComfyUI and was stopped', self.cause(job))
        self.assertEqual((self.tomb(self.ledger(job).client_request_id) or {}).get('stopped_prompt_id'), late)

    def test_post_cas_hang_with_a_cancel_the_cancel_is_settled_and_the_late_prompt_is_stopped(self):
        job = self.second_on_the_line('u1pk')
        before = self.prompts()
        entered, release, patcher = self.held_after_cas()
        with patcher, mock.patch.object(self.api, 'V4_LOCAL_SUBMIT_TIMEOUT_SECONDS', .2):
            t = threading.Thread(target=self.step, daemon=True)
            t.start()
            try:
                self.assertTrue(entered.wait(20))
                self.assertTrue(self.api._vq_cancel_intent(job))
                self.assertEqual(self.api._vq_get(job)['cancel_requested'], 1)
                row = self.api._vq_get(job)
                self.api._vq_recover(alive=ALIVE, now=lambda: row['claimed_at'] + self.api._VQ_STARTING_DEADLINE_SECONDS + 1)
                self.assertEqual(self.ledger_state(job), ('cancelled', None))
                self.assertEqual(self.api._vq_get(job)['cancel_requested'], 2, 'settled together with its tombstone')
                self.assertIsNotNone(self.tomb(self.ledger(job).client_request_id))
            finally:
                release.set()
                t.join(25)
        late = f'comfy-p-{before + 1}'
        self.assertEqual(self.prompts(), before + 1)
        self.assertIn(('cancel_prompt', late), self.fake_client.calls)
        self.assertEqual(self.ledger_state(job), ('cancelled', None))
        self.assertEqual(self.api._comfy_store().active_rows('comfyui-local'), [])

    def test_a_sending_row_never_ends_without_its_tombstone_busy_store(self):
        """Busy line store (another connection holds the write lock): the give-up cannot write the tombstone, so the
        sending row is NOT ended; once the store is free the next look ends it with the tombstone."""
        job = self.second_on_the_line('u1busy')
        self.fake_client.submit_error = ConnectionResetError('lost answer')
        try:
            self.step()
        finally:
            self.fake_client.submit_error = None
        self.assertEqual(self.ledger_state(job), ('queued', None))
        holder = sqlite3.connect(str(self.api._vq_path()), isolation_level=None, check_same_thread=False)
        try:
            holder.execute('BEGIN IMMEDIATE')
            with mock.patch.object(self.api, '_VQ_BUSY_SECONDS', .1):
                self.poll_as_other_process(job)
            self.assertEqual(self.ledger_state(job), ('queued', None), 'ended without a tombstone')
        finally:
            holder.execute('ROLLBACK')
            holder.close()
        self.poll_as_other_process(job)
        self.assertEqual(self.ledger_state(job), ('failed', None))
        self.assertIsNotNone(self.tomb(self.ledger(job).client_request_id))

    def test_an_unanswered_marker_lookup_decides_nothing(self):
        job = self.second_on_the_line('u1tx')
        self.fake_client.submit_error = ConnectionResetError('lost answer')
        try:
            self.step()
        finally:
            self.fake_client.submit_error = None
        down = mock.AsyncMock(return_value=self.api._comfy_provider_module.ComfySubmitOutcome('transport_error', None, 'submission_unknown'))
        record = self.ledger(job)
        with mock.patch.object(self.api.time, 'time', return_value=record.updated_at + 3600), \
                mock.patch.object(self.api, '_V4_SUBMITS_IN_FLIGHT', set()), \
                mock.patch.object(self.api._comfy_provider_module, 'comfy_recover_submit_v4', new=down):
            asyncio.run(self.api._poll_route_before_line(self.api.PollRequest(id=job, expected_project_id=None)))
        self.assertEqual(self.ledger_state(job), ('queued', None))

    def test_a_request_cancelled_at_its_post_await_leaves_a_take_the_marker_binds(self):
        """Request cancellation at the POST await: the prompt reached the engine, the answer never came back. The row
        stays sending (no give-up by a timer alone); the marker lookup binds it and the take runs (not lost, not twice)."""
        job = self.second_on_the_line('u1cx')
        before = self.prompts()
        original = self.fake_client.submit
        gate = threading.Event()

        async def posted_then_hang(prompt, *, client_id=None, extra_data=None):
            answer = await original(prompt, client_id=client_id, extra_data=extra_data)
            self.fake_client.queue_result['queue_pending'] = [[1, answer['prompt_id'], {}, extra_data, []]]
            gate.set()
            await asyncio.sleep(60)
        self.fake_client.submit = posted_then_hang

        async def run():
            task = asyncio.ensure_future(self.api._vq_step())
            await asyncio.to_thread(gate.wait, 20)
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        try:
            asyncio.run(run())
        finally:
            self.fake_client.submit = original
        self.assertEqual(self.ledger_state(job), ('queued', None))
        self.poll_aged(job)
        self.assertEqual(self.ledger_state(job), ('queued', f'comfy-p-{before + 1}'))
        self.assertEqual(self.prompts(), before + 1)
        self.assertNotIn('cancel_prompt', [c[0] for c in self.fake_client.calls])


# --- H11 b: the tombstone pass stops a late copy whose sender died right after its POST (real child, Popen.kill) --------
class TestH11KilledAfterPost(_U1):
    def run_killed_sender(self, prefix, *, cancel):
        job = self.second_on_the_line(prefix)
        barrier = Path(self.temp_dir.name) / prefix
        barrier.mkdir()
        engine = FileEngine(barrier / 'engine.json')
        engine.install(self.fake_client)
        child = subprocess.Popen([sys.executable, __file__, 'kill-after-post', str(barrier), str(self.api._vq_path()),
                                  str(self.api._comfy_store().path)], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True, cwd=os.getcwd())
        try:
            deadline = time.monotonic() + 120
            while not (barrier / 'at-seam').exists():
                self.assertIsNone(child.poll(), (child.stderr.read() or '')[-3000:] if child.poll() is not None else '')
                self.assertLess(time.monotonic(), deadline, 'the child never reached the seam')
                time.sleep(.02)
            self.assertEqual(self.ledger_state(job), ('queued', None))  # the child crossed its CAS: sending
            if cancel:
                self.assertTrue(self.api._vq_cancel_intent(job))
                row = self.api._vq_get(job)
                self.api._vq_recover(alive=ALIVE, now=lambda: row['claimed_at'] + self.api._VQ_STARTING_DEADLINE_SECONDS + 1)
                self.assertEqual(self.ledger_state(job), ('cancelled', None))
            else:
                self.poll_aged(job)  # the real marker lookup on the shared engine: not there yet
                self.assertEqual(self.ledger_state(job), ('failed', None))
            (barrier / 'go').write_text('1', encoding='utf-8')
            while not (barrier / 'posted').exists():
                self.assertIsNone(child.poll(), 'the child ended before it posted')
                self.assertLess(time.monotonic(), deadline, 'the child never posted')
                time.sleep(.02)
            child.kill()  # hard kill right after its POST, before it could bind or stop anything
            child.communicate(timeout=60)
        except BaseException:
            child.kill()
            child.communicate(timeout=60)
            raise
        late = engine.read()['pending'][0][1]
        self.assertEqual(engine.read()['cancelled'], [])
        getattr(self.api, '_VQ_TOMB_STATE', {})['looked'] = 0.0
        asyncio.run(self.api.poll(self.api.PollRequest(id=job, expected_project_id=None)))  # any recovery pass
        print('KILLED_AFTER_POST:', 'cancel=' + str(cancel), 'ledger=', self.ledger_state(job), 'engine=', engine.read())
        self.assertEqual(engine.read()['cancelled'], [late])
        self.assertEqual(engine.read()['pending'], [])
        self.assertIn('was stopped', self.cause(job))
        return job

    def test_no_cancel_the_tombstone_pass_cancels_the_late_copy(self):
        job = self.run_killed_sender('u1k', cancel=False)
        self.assertEqual(self.ledger_state(job), ('failed', None))

    def test_with_a_cancel_the_tombstone_pass_cancels_the_late_copy_and_the_cancel_is_settled(self):
        job = self.run_killed_sender('u1kc', cancel=True)
        self.assertEqual(self.ledger_state(job), ('cancelled', None))
        self.assertEqual(self.api._vq_get(job)['cancel_requested'], 2)


class TestH11Tombstones(_U1):
    def late_copy(self, prefix):
        job = self.second_on_the_line(prefix)
        self.fake_client.submit_error = ConnectionResetError('lost answer')  # sent, its answer lost: sending
        try:
            self.step()
        finally:
            self.fake_client.submit_error = None
        self.assertEqual(self.ledger_state(job), ('queued', None))
        record = self.ledger(job)
        self.assertTrue(self.api._v4_give_up_sending(record, 'submission_unknown', None).is_terminal)
        self.fake_client.queue_result['queue_pending'] = [[9, 'comfy-late', {}, {'studio': {'client_request_id': record.client_request_id}}, []]]
        return job, record.client_request_id

    def test_the_jobs_list_the_starter_and_a_start_look_tombstones_up(self):
        job, crid = self.late_copy('u1j')
        wakes = self.wakes
        self.api._vq_on_startup()
        self.assertEqual(self.wakes, wakes + 1, 'a live tombstone wakes the starter at start (its step looks it up)')
        self.api._video_jobs_for_scope(None, 50)
        self.assertIn(('cancel_prompt', 'comfy-late'), self.fake_client.calls)
        self.assertEqual(self.api._vq_tomb_get(crid)['stopped_prompt_id'], 'comfy-late')
        self.assertFalse(self.api._vq_tomb_any())
        job2, crid2 = self.late_copy('u1s')
        self.fake_client.queue_result['queue_pending'] = [[9, 'comfy-late-2', {}, {'studio': {'client_request_id': crid2}}, []]]
        self.api._VQ_TOMB_STATE['looked'] = 0.0
        self.step()
        self.assertIn(('cancel_prompt', 'comfy-late-2'), self.fake_client.calls)

    def test_a_tombstone_expires_after_24_hours_and_never_cancels_the_takes_own_prompt(self):
        job, crid = self.late_copy('u1x')
        self.api._vq_tomb_exec('UPDATE take_tombstones SET given_up_at = ?', (time.time() - self.api._VQ_TOMB_KEEP_SECONDS - 1,))
        asyncio.run(self.api._vq_tomb_pass(force=True))
        self.assertNotIn(('cancel_prompt', 'comfy-late'), self.fake_client.calls)
        self.assertIsNone(self.api._vq_tomb_get(crid))
        # w47-v1 (cr61 H15): best effort, said so (was 'if it arrives later it is stopped').
        self.assertEqual(self.api.V4_LOST_SUBMIT_CAUSE, 'ComfyUI did not list the take. If it starts there later, Hermes tries to stop it;'
                                                        ' a copy that already finished cannot be undone.')

    def test_a_sending_row_is_never_ended_by_the_unconditional_finish(self):
        job = self.second_on_the_line('u1f')
        self.fake_client.submit_error = ConnectionResetError('lost answer')
        try:
            self.step()
        finally:
            self.fake_client.submit_error = None
        self.assertEqual(self.ledger_state(job), ('queued', None))
        with self.assertRaises(Exception):
            self.api._comfy_store().finish_submit_without_job(studio_job_id=job, expected_project_id=None,
                                                              terminal_status='failed', reason_code='submission_unknown')
        self.assertEqual(self.ledger_state(job), ('queued', None))


# --- H12: an acknowledged row always has a worker (REAL worker, no wake counter) --------------------------------------
class TestH12AdmissionShielded(_U1):
    def real_wake(self):
        def wake():
            self.api._take_wake(self.api._VQ_LOCK, self.api._VQ_FLAG, self.api._VQ_THREADS, self.api._vq_worker,
                                'u1-worker', stale=self.api._vq_worker_stale)
        return mock.patch.object(self.api, '_vq_wake', wake)

    def wait_prompts(self, count, seconds=30):
        deadline = time.monotonic() + seconds
        while self.prompts() < count and time.monotonic() < deadline:
            time.sleep(.05)
        return self.prompts()

    def test_cr5_cancel_gap_corrected_the_take_reaches_the_engine_with_no_further_request(self):
        """cr5/test_cancel_gap.py, correct outcome: the request is cancelled after the admission's COMMIT and before
        its thread returned; the shielded admission still waits for the thread, then wakes a REAL starter, which
        starts the take with no poll, list or retry."""
        entered, release = threading.Event(), threading.Event()
        original = self.api._vq_admit_or_start

        def gate(*a, **kw):
            result = original(*a, **kw)
            entered.set()
            release.wait(20)
            return result
        outcome = {}

        async def run():
            req = self.api.SubmitRequest(schema='studio.generation-request/1', provider_id='comfyui-local',
                                         target_id='minimax-h3-t2v', args={**_ARGS, 'seed': 1}, client_request_id='cancel-gap')
            task = asyncio.create_task(self.api.submit(req))
            self.assertTrue(await asyncio.to_thread(entered.wait, 10))
            task.cancel()
            await asyncio.sleep(.3)
            outcome['done_before_return'] = task.done()  # the shield holds the request until the thread returned
            release.set()
            try:
                await task
            except asyncio.CancelledError:
                outcome['cancelled'] = True
        with self.real_wake(), mock.patch.object(self.api, '_vq_admit_or_start', gate), \
                mock.patch.object(self.api, '_VQ_POLL_SECONDS', .05):
            try:
                asyncio.run(run())
                self.assertEqual(self.wait_prompts(1), 1, 'the acknowledged take never reached the engine')
            finally:
                release.set()
                self.api._vq_stop(timeout=30)
        row = self.api._vq_get_by_request('cancel-gap')
        print('CANCEL_GAP_CORRECTED:', row['state'], 'prompts=', self.prompts(), outcome)
        self.assertFalse(outcome['done_before_return'])
        self.assertTrue(outcome.get('cancelled'))
        self.assertEqual(row['state'], 'started')
        self.assertEqual(self.ledger(row['studio_job_id']).client_request_id, 'cancel-gap')

    def test_an_exact_replay_of_an_outstanding_take_wakes_a_real_starter(self):
        """A starting row whose request vanished (no ledger row, no live claim) is answered to an exact replay with
        the same id, and the replay wakes the starter: the take reaches the engine with no further request."""
        req = self.api.SubmitRequest(schema='studio.generation-request/1', provider_id='comfyui-local',
                                     target_id='minimax-h3-t2v', args={**_ARGS, 'seed': 1}, client_request_id='replay-gap')
        kind, row = self.api._vq_admit_or_start(req, self.api._vq_owner_token(), 'gone-generation')
        self.assertEqual(kind, 'start')
        with self.real_wake(), mock.patch.object(self.api, '_VQ_POLL_SECONDS', .05):
            try:
                replay = self.submit('replay-gap')
                self.assertEqual(replay['details']['id'], row['studio_job_id'])
                self.assertEqual(self.wait_prompts(1), 1)
            finally:
                self.api._vq_stop(timeout=30)
        self.assertEqual(self.api._vq_get(row['studio_job_id'])['state'], 'started')


# --- H13: settle ownership is a lease ----------------------------------------------------------------------------------
class TestH13SettleLease(_U1):
    def running_take_with_cancel(self, crid):
        job = self.submit(crid)['details']['id']
        self.assertTrue(self.ledger(job).provider_job_id)
        self.api._vq_write("UPDATE video_line SET cancel_requested = 1 WHERE studio_job_id = ?", (job,))
        return job

    def blocked_settler(self, job):
        """Actor 1: a settle blocked inside the engine-cancel call; it answers 'not cancelled' when released."""
        entered, release = threading.Event(), threading.Event()
        calls = []
        real = self.fake_client.cancel_prompt

        async def cancel(prompt_id):
            calls.append(prompt_id)
            if len(calls) == 1:
                entered.set()
                await asyncio.to_thread(release.wait, 60)
                return {'cancelled': False}
            return await real(prompt_id)
        self.fake_client.cancel_prompt = cancel
        box = {}
        t = threading.Thread(target=lambda: box.setdefault('r', asyncio.run(self.api._vq_settle_cancel(job, None))), daemon=True)
        t.start()
        self.assertTrue(entered.wait(20))
        return t, release, box, calls

    def expire_lease(self, job):
        self.api._vq_write('UPDATE video_line SET settle_at = ? WHERE studio_job_id = ?',
                           (time.time() - getattr(self.api, '_VQ_SETTLE_LEASE_SECONDS', 60.0) - 1, job))

    def test_a_settle_hung_in_the_engine_cancel_is_taken_over_and_the_old_write_misses(self):
        job = self.running_take_with_cancel('u1lease')
        t, release, box, calls = self.blocked_settler(job)
        try:
            first = self.api._vq_get(job)
            self.assertEqual(first['cancel_requested'], 3)
            self.assertEqual(self.api._vq_get(job)['settle_owner'], self.api._vq_owner_token())
            self.api._vq_settle_pending(alive=ALIVE)  # live lease, same process: left to its holder
            self.assertEqual(len(calls), 1)
            self.expire_lease(job)
            self.api._vq_settle_pending(alive=ALIVE)  # a second actor takes the expired lease over
            self.assertEqual(self.ledger(job).state, 'cancelled')
            after = self.api._vq_get(job)
            self.assertEqual((after['cancel_requested'], after['settle_generation']), (2, None))
        finally:
            release.set()
            t.join(30)
        self.assertEqual(self.api._vq_get(job), after, "the old settler's late write must miss")
        self.assertFalse(self.api._vq_settles_due(alive=ALIVE))
        self.assertEqual(len(calls), 2)  # one duplicate engine cancel after the takeover: harmless

    def test_a_takeover_while_the_old_settler_is_still_inside_keeps_the_new_generation(self):
        job = self.running_take_with_cancel('u1lease2')
        t, release, box, calls = self.blocked_settler(job)
        self.expire_lease(job)
        stale = self.api._vq_get(job)
        claimed = self.api._vq_write("UPDATE video_line SET settle_owner = 'x', settle_at = ?, settle_generation = 'g2'"
                                     " WHERE studio_job_id = ? AND settle_generation IS ?", (time.time(), job, stale['settle_generation']))
        self.assertEqual(claimed, 1)
        release.set()
        t.join(30)
        row = self.api._vq_get(job)
        self.assertEqual((row['cancel_requested'], row['settle_generation']), (3, 'g2'), "the old settler's write hit")

    def test_a_real_second_process_takes_the_expired_settle_over(self):
        job = self.running_take_with_cancel('u1lease3')
        t, release, box, calls = self.blocked_settler(job)
        try:
            self.expire_lease(job)
            child = subprocess.run([sys.executable, __file__, 'settle-takeover', self.temp_dir.name, str(self.api._vq_path()),
                                    str(self.api._comfy_store().path)], capture_output=True, text=True, cwd=os.getcwd(), timeout=180)
            self.assertEqual(child.returncode, 0, child.stderr[-3000:])
            report = json.loads(child.stdout.strip().splitlines()[-1])
            self.assertEqual(report['cancels'], 1, report)
            self.assertEqual(self.ledger(job).state, 'cancelled')
            after = self.api._vq_get(job)
            self.assertEqual(after['cancel_requested'], 2)
        finally:
            release.set()
            t.join(30)
        self.assertEqual(self.api._vq_get(job), after)


# --- Texts ---------------------------------------------------------------------------------------------------------------
class TestU1Texts(_U1):
    def test_texts_and_disclosure_say_only_what_is_true(self):
        root = Path(__file__).resolve().parents[2]
        tools = (root / 'backend' / 'film-suite' / 'agent_tools.py').read_text(encoding='utf-8')
        submit = next(line for line in tools.splitlines() if '"continuo_video_submit"' in line)
        cancel = next(line for line in tools.splitlines() if '"continuo_video_cancel"' in line)
        self.assertIn('also when the request was cancelled', submit)
        # w47-v1 (cr61 H15): the unconditional 'it is stopped' promises are gone; best effort is said instead.
        self.assertIn('Hermes then tries to stop it', submit)
        self.assertIn('needs a restart; the line then continues from where it was', cancel)
        self.assertIn('Hermes tries to stop it', self.api._VQ_CANCEL_PENDING_TEXT)
        data = json.loads((root / 'scripts' / 'catalog-disclosures.json').read_text(encoding='utf-8'))
        line = next(entry for entry in data['background_workers'] if entry.startswith('video-take line'))
        for sentence in ('A submit whose engine ID was lost is checked while Hermes is running and ComfyUI answers; that can take'
                         ' longer than five minutes.',  # w47-v1: was 'up to five minutes' (not a bound)
                         'Media already uploaded to ComfyUI are not deleted.',
                         'A synchronous operation that hangs cannot be forcibly stopped in Python; its helper thread can remain until'
                         ' it returns or the process exits',
                         'A Hermes process that stops responding entirely needs a restart; the line then continues from where it was.',
                         'A late submission may start before Hermes sees it; Hermes then tries to stop it.'):  # was 'is cancelled there'
            self.assertIn(sentence, line)
        self.assertNotIn('each of its steps is time-bounded', line)


def _child_fixture(line_path, ledger_path):
    LineRouteFixture.setUpClass()
    fixture = LineRouteFixture('run')
    fixture.setUp()
    api = fixture.api
    api._vq_path = lambda: line_path
    api._comfy_job_store.close()
    api._comfy_job_store = api._comfy_job_store_module.JobStore(ledger_path)
    return fixture, api


def child_main():
    mode, barrier, line_path, ledger_path = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
    fixture, api = _child_fixture(line_path, ledger_path)
    if mode == 'kill-after-post':
        FileEngine(barrier / 'engine.json').install(fixture.fake_client)
        original = api._comfy_provider_module.comfy_submit_v4

        async def held(**kwargs):  # after the send CAS: wait, POST, then hang until killed
            (barrier / 'at-seam').write_text(api._vq_owner_token(), encoding='utf-8')
            while not (barrier / 'go').exists():
                time.sleep(.02)
            answer = await original(**kwargs)
            (barrier / 'posted').write_text(json.dumps(getattr(answer, 'provider_job_id', None)), encoding='utf-8')
            time.sleep(600)
            return answer
        api._comfy_provider_module.comfy_submit_v4 = held
        asyncio.run(api._vq_step())
        print(json.dumps({'unexpected': 'returned'}))
    elif mode == 'settle-takeover':
        api._vq_settle_pending(alive=lambda _t: True)
        print(json.dumps({'cancels': sum(1 for c in fixture.fake_client.calls if c[0] == 'cancel_prompt')}))


if __name__ == '__main__':
    child_main()
