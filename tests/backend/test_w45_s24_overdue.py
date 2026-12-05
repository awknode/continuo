import asyncio
import threading
from unittest import mock
import httpx
from tests.backend import test_w45_s17_request_publication as s17


class TestOverdue(s17.RequestPublicationTests):
    def test_stuck_publication_is_reported_on_another_list_request(self):
        job_id = self.rendered_not_collected(self.project_scope)
        started, release = threading.Event(), threading.Event()
        ingestor = self.ingestor()
        original = ingestor.ingest_and_publish
        def blocked(*args, **kwargs):
            started.set()
            release.wait(10)
            return original(*args, **kwargs)
        async def run():
            transport = httpx.ASGITransport(app=self.app)
            async with httpx.AsyncClient(transport=transport, base_url='http://t', timeout=15) as client:
                body = {'schema': 'studio.jobs-list/1', 'owner_scope': self.project_scope}
                first = asyncio.create_task(client.post('/jobs/list', json=body))
                try:
                    for _ in range(200):
                        if started.is_set():
                            break
                        await asyncio.sleep(.01)
                    self.assertTrue(started.is_set())
                    await asyncio.sleep(.15)
                    self.now[0] += self.api._READY_COLLECT_RETRY_SECONDS + 1
                    answer = (await asyncio.wait_for(client.post('/jobs/list', json=body), 2)).json()
                    row = next(row for row in answer['jobs'] if row['job_id'] == job_id)
                    self.assertEqual(row.get('collect_error'), 'TimeoutError')
                finally:
                    release.set()
                    await first
        with mock.patch.object(ingestor, 'ingest_and_publish', blocked), mock.patch.object(self.api, '_READY_COLLECT_TIMEOUT_SECONDS', .05):
            asyncio.run(run())


for _name in dir(s17.RequestPublicationTests):
    if _name.startswith('test_') and _name not in TestOverdue.__dict__:
        setattr(TestOverdue, _name, None)
