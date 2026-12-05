import asyncio
from tests.backend import test_image_ready_collect as rc

class TestRetryExclusions(rc.ReadyCollectTests):
    def test_2000_foreign_retries_hide_own_prefix(self):
        import copy
        seed = self.rendered_not_collected(self.project_scope)
        good = self.rendered_not_collected(self.project_scope)
        store = self.handoff(self.project_scope).producer_jobs()
        source = store.get_job(seed)
        c = store._connect(); ids = [seed]
        try:
            c.execute('BEGIN IMMEDIATE')
            for i in range(200):
                key = f'prefix-independent-{i}'
                fresh = store._make_job(key, key, source['request_snapshot'])
                job = copy.deepcopy(source)
                for field in ('image_producer_job_id','idempotency_key','client_request_id'):
                    job[field] = fresh[field]
                job['provider']['prompt_id'] = f'independent-prompt-{i}'
                job['provider']['client_request_id'] = fresh['client_request_id']
                job['submit_reconciliation']['provider_prompt_id'] = job['provider']['prompt_id']
                job['submit_reconciliation']['client_request_id'] = fresh['client_request_id']
                job['submit_intent']['client_request_id'] = fresh['client_request_id']
                store._insert_job(c,job); ids.append(job['image_producer_job_id'])
            c.execute('UPDATE image_producer_jobs SET rowid=10000 WHERE image_producer_job_id=?',(good,))
            c.execute('COMMIT')
        finally: c.close()
        self.api._READY_COLLECT_LAST_TRY.update({f'foreign-{i}':self.now[0] for i in range(2000)})
        self.api._READY_COLLECT_LAST_TRY.update({job_id:self.now[0] for job_id in ids})
        result=asyncio.run(self.api._collect_owned_ready_image_jobs(self.project_scope))
        assert good in result
        assert store.get_job(good)['state'] == 'published'

    def test_five_thousand_sql_exclusions(self):
        job = self.rendered_not_collected(self.project_scope)
        _, jobs, states = self.api._image_scope_services(self.project_scope)
        excluded = {f"foreign-{i}" for i in range(5000)}
        rows = self.api._oldest_owned_collect_rows(self.project_scope, jobs, states, excluded)
        assert job in [row["image_producer_job_id"] for row in rows]

for _name in dir(rc.ReadyCollectTests):
    if _name.startswith("test_") and _name not in TestRetryExclusions.__dict__:
        setattr(TestRetryExclusions, _name, None)
