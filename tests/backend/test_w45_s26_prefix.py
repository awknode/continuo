from tests.backend import test_image_ready_collect as rc
import asyncio
import copy


class TestPrefix(rc.ReadyCollectTests):
    def test_throttled_prefix_cannot_hide_later_ready_job(self):
        seed = self.rendered_not_collected(self.project_scope)
        good = self.rendered_not_collected(self.project_scope)
        store = self.handoff(self.project_scope).producer_jobs()
        source = store.get_job(seed)
        snapshot = source['request_snapshot']
        connection = store._connect()
        ids = [seed]
        try:
            connection.execute('BEGIN IMMEDIATE')
            for i in range(200):
                key = f'prefix-{i}'
                fresh = store._make_job(key, key, snapshot)
                job = copy.deepcopy(source)
                for field in ('image_producer_job_id', 'idempotency_key', 'client_request_id'):
                    job[field] = fresh[field]
                job['provider']['prompt_id'] = f'prefix-prompt-{i}'
                job['provider']['client_request_id'] = fresh['client_request_id']
                job['submit_reconciliation']['provider_prompt_id'] = job['provider']['prompt_id']
                job['submit_reconciliation']['client_request_id'] = fresh['client_request_id']
                job['submit_intent']['client_request_id'] = fresh['client_request_id']
                store._insert_job(connection, job)
                ids.append(job['image_producer_job_id'])
            connection.execute('UPDATE image_producer_jobs SET rowid=10000 WHERE image_producer_job_id=?', (good,))
            connection.execute('COMMIT')
        finally:
            connection.close()
        self.api._READY_COLLECT_LAST_TRY.update({job_id: self.now[0] for job_id in ids})
        result = asyncio.run(self.api._collect_owned_ready_image_jobs(self.project_scope))
        self.assertIn(good, result)
        self.assertEqual(store.get_job(good)['state'], 'published')


for _name in dir(rc.ReadyCollectTests):
    if _name.startswith('test_') and _name not in TestPrefix.__dict__:
        setattr(TestPrefix, _name, None)
