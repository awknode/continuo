import asyncio
import importlib
import threading

from tests.backend.test_w45_s21_publication_thread import PublicationThreadTests


class TestPublicationBound(PublicationThreadTests):
    def test_six_collects_share_four_slots_before_fetch(self):
        module = importlib.import_module(self.api._image_contract_module().__package__ + '.image_collect')
        release = threading.Event()
        started = []
        fetched = []
        class Store:
            def get_job(self, key):
                return {'state': 'ready', 'image_producer_job_id': key, 'provider': {'prompt_id': 'p', 'target_id': 't'}, 'capability_manifest_sha256': 'a', 'api_graph_sha256': 'b', 'request_snapshot_sha256': 'c', 'context_basis': {}}
        class Ingestor:
            def ingest_and_publish(self, *args, **kwargs):
                started.append(threading.current_thread())
                release.wait(5)
                return {'state': 'published'}
        async def fetch(ref):
            fetched.append(ref)
            return b'picture'
        collectors = [module.ImageResultCollector(job_store=Store(), ingestor=Ingestor(), fetch=fetch) for _ in range(2)]
        descriptor = {'filename': 'x.png', 'subfolder': '', 'type': 'temp'}
        async def run():
            tasks = [asyncio.create_task(collectors[i % 2].collect(str(i), descriptor)) for i in range(6)]
            try:
                await asyncio.sleep(.3)
                self.assertEqual(len(started), 4)
                self.assertEqual(len(fetched), 4)
            finally:
                release.set()
                await asyncio.gather(*tasks, return_exceptions=True)
        asyncio.run(run())


for _name in dir(PublicationThreadTests):
    if _name.startswith('test_') and _name not in TestPublicationBound.__dict__:
        setattr(TestPublicationBound, _name, None)
