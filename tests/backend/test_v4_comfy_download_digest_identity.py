"""Regression: real V4 Comfy stream -> PrivateOperations.mark_downloaded.

The plugin loader used to execute ``bounded_download`` twice (once for the
private-operations module, once for the Comfy client/provider), so the digest
returned by ``comfy_stream_output_v4`` was an instance of a *different*
``DownloadDigest`` class than the one ``mark_downloaded`` checks with
``isinstance``.  Publication of every real Comfy V4 output then failed with
``output_invalid``.  Existing route tests faked the delivery seams and could not
see it.  This test streams real bytes over loopback HTTP through the unpatched
``ComfyUIClient.stream_view_to_sink`` (only the fixed-origin URL is redirected
to a local fixture server) and hands the provider digest to the real private
operations service.
"""

from __future__ import annotations

import asyncio
import dataclasses
import hashlib
import tempfile
import threading
import unittest
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

_PAYLOAD = hashlib.sha256(b"h3-v4-digest-identity").digest() * 4096  # 131072 bytes
_FILENAME = "Studio_MiniMax_H3_fixture_.mp4"


class _ViewHandler(BaseHTTPRequestHandler):
    requests: list[str] = []

    def do_GET(self) -> None:  # noqa: N802
        type(self).requests.append(self.path)
        parsed = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(parsed.query)
        if parsed.path != "/view" or query.get("filename") != [_FILENAME] or query.get("type") != ["output"]:
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Content-Length", str(len(_PAYLOAD)))
        self.end_headers()
        self.wfile.write(_PAYLOAD)

    def log_message(self, *args: object) -> None:
        return


class V4ComfyDownloadDigestIdentityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        _ViewHandler.requests = []
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _ViewHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.fixture_origin = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def _redirected_urlopen(self):
        client_module = self.api._comfy_client_module
        real_urlopen = client_module.urlopen
        fixed_origin = client_module.DEFAULT_ORIGIN

        def urlopen(request: urllib.request.Request, *, timeout: float | None = None):
            url = request.full_url
            self.assertTrue(url.startswith(f"{fixed_origin}/view?"), url)
            rerouted = urllib.request.Request(self.fixture_origin + url[len(fixed_origin):], method=request.get_method())
            return real_urlopen(rerouted, timeout=timeout)

        return mock.patch.object(client_module, "urlopen", side_effect=urlopen)

    def _delivery(self, operations, output: Path):
        prepared = operations.prepare(
            studio_job_id="studio_digest_identity",
            client_request_id="client_digest_identity",
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v-sampling-v2",
            project_id=None,
            destination=output,
            requested_basename="video.mp4",
            request_hash="e" * 64,
        )
        row = SimpleNamespace(
            studio_job_id="studio_digest_identity",
            client_request_id="client_digest_identity",
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v-sampling-v2",
            project_id=None,
            destination_identity=prepared.destination_identity,
            requested_basename="video.mp4",
            request_hash="e" * 64,
        )
        handle = operations.mark_ledgered(prepared, row)
        delivery = operations.open_delivery(handle)
        return delivery, operations.open_sink(delivery)

    def test_real_comfy_stream_digest_is_accepted_by_mark_downloaded_and_published(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            delivery, sink = self._delivery(operations, output)
            with self._redirected_urlopen():
                digest = asyncio.run(
                    self.api._comfy_provider_module.comfy_stream_output_v4(
                        client=self.api._comfy_client_module.ComfyUIClient(),
                        output_identity={"filename": _FILENAME, "subfolder": "", "type": "output"},
                        sink=sink,
                    )
                )
            self.assertTrue(any(path.startswith("/view?") for path in _ViewHandler.requests))
            self.assertEqual(digest.sha256, hashlib.sha256(_PAYLOAD).hexdigest())
            self.assertEqual(digest.bytes_written, len(_PAYLOAD))

            operations.mark_downloaded(delivery, digest)
            published = operations.publish_or_adopt(delivery, digest)

            self.assertEqual(published.output_sha256, hashlib.sha256(_PAYLOAD).hexdigest())
            self.assertEqual(published.output_bytes, len(_PAYLOAD))
            self.assertEqual((output / "video.mp4").read_bytes(), _PAYLOAD)
            self.assertFalse(delivery._state.partial_path.exists())

    def test_foreign_same_named_digest_class_is_still_rejected(self) -> None:
        @dataclasses.dataclass(frozen=True)
        class DownloadDigest:  # same name, foreign class object
            sha256: str
            bytes_written: int

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            delivery, sink = self._delivery(operations, output)
            sink.write(_PAYLOAD)
            sink.flush_and_close()
            sink.worker_finished()
            forged = DownloadDigest(hashlib.sha256(_PAYLOAD).hexdigest(), len(_PAYLOAD))
            with self.assertRaises(self.api.PrivateOperationError) as caught:
                operations.mark_downloaded(delivery, forged)
            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertFalse((output / "video.mp4").exists())


if __name__ == "__main__":
    unittest.main()
