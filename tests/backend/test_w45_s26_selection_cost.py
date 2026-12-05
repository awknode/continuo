import copy
import time
from unittest import mock
from tests.backend import test_image_ready_collect as rc


class TestSelectionCost(rc.ReadyCollectTests):
    def test_10000_row_list_selection_under_100ms(self):
        owned = self.rendered_not_collected(self.project_scope)
        foreign = self.rendered_not_collected(rc.SCRATCH)
        store = self.handoff(self.project_scope).producer_jobs()
        source = store.get_job(owned)
        snapshots = [source['request_snapshot'], store.get_job(foreign)['request_snapshot']]
        connection = store._connect()
        try:
            connection.execute('BEGIN IMMEDIATE')
            for i in range(9998):
                key = f'cost-{i}'
                fresh = store._make_job(key, key, snapshots[0 if i < 199 else i % 2])
                if i < 199:
                    job = copy.deepcopy(source)
                    for field in ('image_producer_job_id', 'idempotency_key', 'client_request_id'):
                        job[field] = fresh[field]
                    job['provider']['prompt_id'] = f'cost-prompt-{i}'
                    job['provider']['client_request_id'] = fresh['client_request_id']
                    job['submit_reconciliation']['provider_prompt_id'] = job['provider']['prompt_id']
                    job['submit_reconciliation']['client_request_id'] = fresh['client_request_id']
                    job['submit_intent']['client_request_id'] = fresh['client_request_id']
                else:
                    job = fresh
                store._insert_job(connection, job)
            connection.execute('COMMIT')
        finally:
            connection.close()
        elapsed = []
        select = self.api._oldest_owned_collect_rows
        def timed(*args, **kwargs):
            start = time.perf_counter()
            try:
                return select(*args, **kwargs)
            finally:
                elapsed.append((time.perf_counter() - start) * 1000)
        async def status(_): return None
        coordinator = self.handoff(self.project_scope).producer_coordinator()
        with mock.patch.object(self.api, '_oldest_owned_collect_rows', timed), mock.patch.object(coordinator, 'status', status):
            self.listed(self.project_scope)
        print(f'10k list selection: {elapsed[0]:.1f} ms', flush=True)
        self.assertLess(elapsed[0], 100)


for _name in dir(rc.ReadyCollectTests):
    if _name.startswith('test_') and _name not in TestSelectionCost.__dict__:
        setattr(TestSelectionCost, _name, None)
