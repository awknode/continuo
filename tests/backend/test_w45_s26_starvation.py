import asyncio
import threading
from unittest import mock

import httpx
from tests.backend import test_w45_s17_request_publication as s17


class TestStarvation(s17.RequestPublicationTests):
    def test_two_hung_publishers_do_not_block_a_later_job(self):
        ids = [self.rendered_not_collected(self.project_scope) for _ in range(3)]
        started, release = set(), threading.Event()
        ingestor = self.ingestor()
        original = ingestor.ingest_and_publish
        def gated(*args, **kwargs):
            job_id = args[0]
            if job_id in ids[:2]:
                started.add(job_id)
                release.wait(15)
            return original(*args, **kwargs)
        async def run():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url='http://t') as client:
                body = {'schema': 'studio.jobs-list/1', 'owner_scope': self.project_scope}
                first = asyncio.create_task(client.post('/jobs/list', json=body))
                try:
                    for _ in range(300):
                        if len(started) == 2:
                            break
                        await asyncio.sleep(.01)
                    self.assertEqual(len(started), 2)
                    self.now[0] += self.api._READY_COLLECT_RETRY_SECONDS + 1
                    for _ in range(2):
                        await asyncio.wait_for(client.post('/jobs/list', json=body), 5)
                    self.assertEqual(self.ledger_state(self.project_scope, ids[2])['state'], 'published')
                finally:
                    release.set()
                    await first
        with mock.patch.object(ingestor, 'ingest_and_publish', gated), mock.patch.object(self.api, '_READY_COLLECT_TIMEOUT_SECONDS', .05):
            asyncio.run(run())


for _name in dir(s17.RequestPublicationTests):
    if _name.startswith('test_') and _name not in TestStarvation.__dict__:
        setattr(TestStarvation, _name, None)
