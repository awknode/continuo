"""A Hermes-only plugin start resumes a previously admitted take."""
import asyncio
import importlib.util
import json
import time
from unittest import mock

from tests.backend.helpers import repository_root
from tests.backend.test_w46_queue_video_line import LineFixture, LineRouteFixture, _ARGS
from tests.backend.test_agent_route_tools import load_tools


class RestartTests(LineFixture):
    submit = LineRouteFixture.submit
    end = LineRouteFixture.end
    prompts = LineRouteFixture.prompts

    def test_registration_resumes_without_asgi_lifespan_or_request(self):
        handler = load_tools().handlers_for(self.api)['continuo_video_submit']
        def submit(crid):
            answer = json.loads(asyncio.run(handler({'schema': 'studio.generation-request/1',
                'provider_id': 'comfyui-local', 'target_id': 'minimax-h3-t2v',
                'client_request_id': crid, 'args': _ARGS})))
            self.assertTrue(answer['ok'], answer)
            return answer['data']['details']['id']
        with mock.patch.object(self.api, '_vq_wake'):
            active = submit('restart-active')
            waiting = submit('restart-waiting')
        self.end(active)
        path = repository_root() / 'backend' / 'film-suite' / '__init__.py'
        spec = importlib.util.spec_from_file_location('test_m1_registration', path)
        plugin = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(plugin)
        # The registered Hermes tools dispatch through ASGITransport, which never starts lifespan.
        store = self.api._comfy_store()
        module = self.api._comfy_job_store_module
        self.api._comfy_job_store = None  # a fresh Hermes process has not opened the ledger yet
        def open_store():
            self.api._comfy_job_store = store
            return store
        with mock.patch.dict('sys.modules', {'hermes_dashboard_plugin_film-suite': self.api}), \
             mock.patch.object(module, 'state_root', return_value=store.path.parent), \
             mock.patch.object(self.api, '_comfy_store', side_effect=open_store):
            plugin.register(mock.Mock())
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and self.api._vq_get(waiting)['state'] != 'started':
                time.sleep(.05)
            self.assertEqual(self.api._vq_get(waiting)['state'], 'started', self.api._vq_get(waiting))
            self.assertEqual(self.prompts(), 2)
