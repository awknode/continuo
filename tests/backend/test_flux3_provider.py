from __future__ import annotations

import importlib
import importlib.util
import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock

from tests.backend.helpers import add_hermes_agent_to_sys_path, repository_root


def run_async(awaitable):
    return asyncio.run(awaitable)


_PACKAGE_NAME = "task5_flux3_provider_test_generation"


class FakeFlux3:
    """Minimal stand-in for tools.flux3_video_tool recording handler calls."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict, dict]] = []

    async def _handle_text_to_video(self, args: dict, **kwargs: object) -> str:
        self.calls.append(("text_to_video", dict(args), dict(kwargs)))
        return json.dumps({"id": "job-t2v", "status": "queued", "retry_after": 5})

    async def _handle_image_to_video(self, args: dict, **kwargs: object) -> str:
        self.calls.append(("image_to_video", dict(args), dict(kwargs)))
        return json.dumps({"id": "job-i2v", "status": "queued", "retry_after": 5})

    async def _handle_keyframes_to_video(self, args: dict, **kwargs: object) -> str:
        self.calls.append(("keyframes_to_video", dict(args), dict(kwargs)))
        return json.dumps({"id": "job-k2v", "status": "queued", "retry_after": 5})

    async def _handle_video_continuation(self, args: dict, **kwargs: object) -> str:
        self.calls.append(("video_continuation", dict(args), dict(kwargs)))
        return json.dumps({"id": "job-vc", "status": "queued", "retry_after": 5})

    async def _handle_get_result(self, args: dict, **kwargs: object) -> str:
        self.calls.append(("get_result", dict(args), dict(kwargs)))
        return json.dumps({"id": args.get("id"), "status": "completed"})


def _load_package() -> ModuleType:
    # flux3_provider imports Hermes core (tools.url_safety -> utils ->
    # hermes_yaml).  The core venv's editable-install finder maps only the
    # top-level modules that existed at install time and lacks the newer
    # top-level ``hermes_yaml`` module, so expose the installed Hermes Agent
    # root exactly like the gateway process (and the other backend tests) do.
    add_hermes_agent_to_sys_path()
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        generation_dir / "__init__.py",
        submodule_search_locations=[str(generation_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load generation package")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


class Flux3ProviderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.provider_module = importlib.import_module(f"{_PACKAGE_NAME}.paid.flux3_provider")  # Changed by w20-cat: in generation/paid/

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.flux3 = FakeFlux3()
        self.provider = self.provider_module.Flux3Provider(self.flux3)

    def test_provider_exposes_exactly_the_four_legacy_modes(self) -> None:
        self.assertEqual(
            set(self.provider.handlers),
            {
                "text_to_video",
                "image_to_video",
                "keyframes_to_video",
                "video_continuation",
            },
        )

    def test_submit_text_to_video_invokes_exact_handler_with_exact_args(self) -> None:
        args = {"prompt": "  exact artist prompt  ", "duration": 5, "aspect_ratio": "16:9"}
        result = run_async(self.provider.submit("text_to_video", args))
        self.assertEqual(self.flux3.calls, [("text_to_video", args, {})])
        self.assertEqual(json.loads(result)["id"], "job-t2v")

    def test_submit_image_to_video_invokes_exact_handler_with_exact_args(self) -> None:
        args = {"prompt": "move", "input_image": "C:\\frame.png", "seed": 7}
        result = run_async(self.provider.submit("image_to_video", args))
        self.assertEqual(self.flux3.calls, [("image_to_video", args, {})])
        self.assertEqual(json.loads(result)["id"], "job-i2v")

    def test_submit_keyframes_to_video_invokes_exact_handler_with_exact_args(self) -> None:
        args = {"prompt": "pan", "input_images": ["a.png", "b.png"], "keyframe_indices": [0, 24]}
        result = run_async(self.provider.submit("keyframes_to_video", args))
        self.assertEqual(self.flux3.calls, [("keyframes_to_video", args, {})])
        self.assertEqual(json.loads(result)["id"], "job-k2v")

    def test_submit_video_continuation_invokes_exact_handler_with_exact_args(self) -> None:
        args = {"prompt": "continue", "input_video": "C:\\clip.mp4", "duration": 10}
        result = run_async(self.provider.submit("video_continuation", args))
        self.assertEqual(self.flux3.calls, [("video_continuation", args, {})])
        self.assertEqual(json.loads(result)["id"], "job-vc")

    def test_submit_unknown_mode_raises_without_invoking_anything(self) -> None:
        with self.assertRaises(KeyError):
            run_async(self.provider.submit("not_a_mode", {"prompt": "x"}))
        self.assertEqual(self.flux3.calls, [])

    def test_submit_passes_legacy_receipt_fields_through_unchanged(self) -> None:
        args = {"prompt": "retry fields"}
        result = run_async(self.provider.submit("text_to_video", args))
        decoded = json.loads(result)
        self.assertEqual(decoded["status"], "queued")
        self.assertEqual(decoded["retry_after"], 5)
        self.assertIn("id", decoded)

    def test_poll_invokes_result_handler_with_exact_id(self) -> None:
        result = run_async(self.provider.poll({"id": "job-123"}))
        self.assertEqual(self.flux3.calls, [("get_result", {"id": "job-123"}, {})])
        self.assertEqual(json.loads(result)["status"], "completed")

    def test_poll_preserves_save_to_argument(self) -> None:
        result = run_async(
            self.provider.poll({"id": "job-123", "save_to": "C:\\renders\\take.mp4"})
        )
        self.assertEqual(
            self.flux3.calls,
            [("get_result", {"id": "job-123", "save_to": "C:\\renders\\take.mp4"}, {})],
        )
        self.assertEqual(json.loads(result)["id"], "job-123")

    def test_validate_common_requires_prompt(self) -> None:
        self.assertEqual(self.provider.validate("text_to_video", {}), "A prompt is required.")

    def test_validate_common_rejects_bad_aspect_ratio(self) -> None:
        self.assertEqual(
            self.provider.validate("text_to_video", {"prompt": "x", "aspect_ratio": "square"}),
            "Aspect ratio not supported.",
        )

    def test_validate_common_rejects_bad_duration(self) -> None:
        self.assertEqual(
            self.provider.validate("text_to_video", {"prompt": "x", "duration": 4}),
            "Duration must be auto or a whole number from 5 to 20 seconds.",
        )

    def test_validate_common_rejects_non_720p_resolution(self) -> None:
        self.assertEqual(
            self.provider.validate("text_to_video", {"prompt": "x", "resolution": "1080p"}),
            "This model currently supports only 720p output.",
        )

    def test_validate_common_rejects_bad_boolean(self) -> None:
        self.assertEqual(
            self.provider.validate("text_to_video", {"prompt": "x", "grounding": "yes"}),
            "grounding must be true or false.",
        )

    def test_validate_common_rejects_bad_seed(self) -> None:
        self.assertEqual(
            self.provider.validate("text_to_video", {"prompt": "x", "seed": -1}),
            "Seed must be a whole number from 0 to 4,294,967,295.",
        )

    def test_validate_image_mode_requires_input_image(self) -> None:
        self.assertEqual(
            self.provider.validate("image_to_video", {"prompt": "x"}),
            "Image-to-video needs one opening-frame image path or URL.",
        )

    def test_validate_keyframes_mode_requires_images_and_indices(self) -> None:
        self.assertEqual(
            self.provider.validate("keyframes_to_video", {"prompt": "x"}),
            "Keyframes need 1–10 image paths or URLs.",
        )
        self.assertEqual(
            self.provider.validate(
                "keyframes_to_video",
                {"prompt": "x", "input_images": ["a.png"], "keyframe_indices": [0, 24]},
            ),
            "Supply exactly one frame index for each keyframe.",
        )
        self.assertEqual(
            self.provider.validate(
                "keyframes_to_video",
                {"prompt": "x", "input_images": ["a.png", "b.png"], "keyframe_indices": [0, 0]},
            ),
            "Each keyframe index must be unique.",
        )

    def test_validate_continuation_mode_requires_input_video(self) -> None:
        self.assertEqual(
            self.provider.validate("video_continuation", {"prompt": "x"}),
            "Video continuation needs one MP4 path or URL.",
        )

    def test_validate_returns_none_for_valid_args(self) -> None:
        self.assertIsNone(
            self.provider.validate(
                "text_to_video",
                {"prompt": "x", "duration": 10, "aspect_ratio": "16:9", "seed": 1},
            )
        )

    def test_poll_save_destination_returns_none_for_missing(self) -> None:
        self.assertIsNone(self.provider.poll_save_destination(None))
        self.assertIsNone(self.provider.poll_save_destination("   "))

    def test_poll_save_destination_resolves_folder_to_first_free_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "video.mp4").write_bytes(b"existing")
            for suffix in range(2, 52):
                (root / f"video-{suffix}.mp4").write_bytes(b"existing")
            self.assertEqual(
                self.provider.poll_save_destination(str(root)),
                str(root / "video-52.mp4"),
            )

    def test_poll_save_destination_keeps_explicit_file(self) -> None:
        self.assertEqual(
            self.provider.poll_save_destination("C:" + chr(92) + "renders" + chr(92) + "take.mp4"),
            "C:" + chr(92) + "renders" + chr(92) + "take.mp4",
        )


_ONE_MIB = 1024 * 1024


class HostileAsyncResponse:
    def __init__(
        self,
        chunks: list[bytes],
        *,
        status_code: int = 200,
        content_length: int | None = None,
    ) -> None:
        self.status_code = status_code
        self.headers = {} if content_length is None else {"Content-Length": str(content_length)}
        self._chunks = list(chunks)
        self.aiter_started = False
        self.bytes_yielded = 0
        self.closed = False

    @property
    def content(self):
        raise AssertionError("gateway response.content must not be accessed")

    def json(self):
        raise AssertionError("gateway response.json() must not be accessed")

    async def aiter_bytes(self, *args, **kwargs):
        self.aiter_started = True
        for chunk in self._chunks:
            self.bytes_yielded += len(chunk)
            yield chunk

    async def aclose(self) -> None:
        self.closed = True


class HostileAsyncClient:
    class _Stream:
        def __init__(self, response: HostileAsyncResponse) -> None:
            self.response = response

        async def __aenter__(self):
            return self.response

        async def __aexit__(self, *exc_info: object) -> None:
            await self.response.aclose()

    def __init__(self, response: HostileAsyncResponse) -> None:
        self.response = response
        self.stream_calls: list[tuple] = []
        self.closed = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        self.closed = True

    def stream(self, method, url, *, headers, json=None):
        self.stream_calls.append((method, url, headers, json))
        return self._Stream(self.response)

    async def post(self, *args, **kwargs):
        raise AssertionError("gateway must use client.stream for POST")

    async def get(self, *args, **kwargs):
        raise AssertionError("gateway must use client.stream for GET")


class ProjectScopeTests(unittest.TestCase):
    """Contract-4 managed adapter tests: no legacy JobStore/media path."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.provider_module = importlib.import_module(f"{_PACKAGE_NAME}.paid.flux3_provider")  # Changed by w20-cat: in generation/paid/

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def test_managed_submit_streams_valid_json_and_closes_response_and_client(self) -> None:
        body = b'{"details":{"id":"managed-stream-1","status":"Queued"}}'
        response = HostileAsyncResponse([body], content_length=len(body))
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return {"prompt": args["prompt"]}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "exact"},
                client_request_id="managed-stream",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )

        self.assertEqual(result.kind, "accepted")
        self.assertEqual(result.provider_job_id, "managed-stream-1")
        self.assertEqual(
            client.stream_calls,
            [
                (
                    "POST",
                    "https://gateway.example/generations",
                    {"Authorization": "Bearer test", "Content-Type": "application/json"},
                    {"prompt": "exact"},
                )
            ],
        )
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_submit_rejects_declared_oversize_before_first_chunk(self) -> None:
        response = HostileAsyncResponse(
            [b"never-read"],
            content_length=_ONE_MIB + 1,
        )
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return {"prompt": args["prompt"]}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "oversize"},
                client_request_id="managed-oversize",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )

        self.assertEqual(result.kind, "malformed")
        self.assertFalse(response.aiter_started)
        self.assertEqual(response.bytes_yielded, 0)
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_submit_caps_missing_length_at_one_mib_plus_one(self) -> None:
        response = HostileAsyncResponse([b"x" * _ONE_MIB, b"y", b"z"])
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return {"prompt": args["prompt"]}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "missing-length"},
                client_request_id="managed-missing-length",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )

        self.assertEqual(result.kind, "malformed")
        self.assertTrue(response.aiter_started)
        self.assertEqual(response.bytes_yielded, _ONE_MIB + 1)
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_submit_rejects_false_declared_length_during_read(self) -> None:
        response = HostileAsyncResponse(
            [b"1", b"2", b"3", b"4"],
            content_length=2,
        )
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return {"prompt": args["prompt"]}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "false-length"},
                client_request_id="managed-false-length",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )

        self.assertEqual(result.kind, "malformed")
        self.assertEqual(response.bytes_yielded, 3)
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_submit_rejects_truncated_declared_length_after_read(self) -> None:
        body = b'{"details":{"id":"managed-truncated","status":"Queued"}}'
        response = HostileAsyncResponse([body], content_length=len(body) + 1)
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return {"prompt": args["prompt"]}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "truncated-length"},
                client_request_id="managed-truncated-length",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )

        self.assertEqual(result.kind, "malformed")
        self.assertEqual(response.bytes_yielded, len(body))
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_poll_normalizes_ready_and_rejects_unknown_status(self) -> None:
        class Core:
            def _submit_args(self, mode, args):
                return dict(args)

        async def poll(body: bytes):
            response = HostileAsyncResponse([body], content_length=len(body))
            client = HostileAsyncClient(response)
            result = await self.provider_module.poll_managed(
                provider_job_id="managed-status",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
            self.assertTrue(response.closed)
            self.assertTrue(client.closed)
            return result

        ready = run_async(poll(
            b'{"details":{"status":"Ready","result":{"sample":"https://media.example/out.mp4"}}}'
        ))
        self.assertEqual(ready.kind, "accepted")
        self.assertEqual(ready.status, "ready")
        self.assertEqual(ready.sample_url, "https://media.example/out.mp4")

        unknown = run_async(poll(b'{"details":{"status":"Bogus"}}'))
        self.assertEqual(unknown.kind, "malformed")
        self.assertIsNone(unknown.status)

    def test_managed_submit_rejects_unknown_optional_status(self) -> None:
        body = b'{"details":{"id":"managed-status","status":"Bogus"}}'
        response = HostileAsyncResponse([body], content_length=len(body))
        client = HostileAsyncClient(response)

        class Core:
            def _submit_args(self, mode, args):
                return dict(args)

        result = run_async(self.provider_module.submit_managed(
            mode="text_to_video",
            args={"prompt": "status"},
            client_request_id="managed-status-submit",
            core=Core(),
            endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
            headers_fn=lambda _: {"Authorization": "Bearer test"},
            client_factory=lambda **kwargs: client,
        ))
        self.assertEqual(result.kind, "malformed")
        self.assertIsNone(result.provider_job_id)

    def test_managed_gateway_rejects_redirect_status_with_valid_json(self) -> None:
        class Core:
            def _submit_args(self, mode, args):
                return dict(args)

        submit_body = b'{"details":{"id":"redirected","status":"Queued"}}'
        submit_response = HostileAsyncResponse(
            [submit_body], status_code=302, content_length=len(submit_body)
        )
        submit_client = HostileAsyncClient(submit_response)
        submitted = run_async(self.provider_module.submit_managed(
            mode="text_to_video",
            args={"prompt": "redirect"},
            client_request_id="redirect-submit",
            core=Core(),
            endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
            headers_fn=lambda _: {"Authorization": "Bearer test"},
            client_factory=lambda **kwargs: submit_client,
        ))
        self.assertNotEqual(submitted.kind, "accepted")
        self.assertIsNone(submitted.provider_job_id)

        poll_body = b'{"details":{"status":"Ready","result":{"sample":"https://media.example/out.mp4"}}}'
        poll_response = HostileAsyncResponse(
            [poll_body], status_code=302, content_length=len(poll_body)
        )
        poll_client = HostileAsyncClient(poll_response)
        polled = run_async(self.provider_module.poll_managed(
            provider_job_id="redirected",
            core=Core(),
            endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
            headers_fn=lambda _: {"Authorization": "Bearer test"},
            client_factory=lambda **kwargs: poll_client,
        ))
        self.assertNotEqual(polled.kind, "accepted")
        self.assertIsNone(polled.sample_url)

    def test_managed_submit_uses_gateway_once_and_never_legacy_media_prepare(self) -> None:
        calls: list[tuple] = []

        class Core:
            def _submit_args(self, mode, args):
                calls.append(("submit_args", mode, dict(args)))
                return {"prompt": args["prompt"]}

            def _prepare_media(self, *args, **kwargs):
                raise AssertionError("Contract-4 must not resolve media through the legacy core")

        body = b'{"details":{"id":"managed-p-1","status":"Queued"}}'
        response = HostileAsyncResponse([body], content_length=len(body))
        client = HostileAsyncClient(response)

        def endpoints(provider):
            self.assertEqual(provider, "bfl")
            return {"base_url": "https://gateway.example"}

        def headers(url):
            return {"Authorization": "Bearer test"}

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "exact prompt"},
                client_request_id="client-managed",
                core=Core(),
                endpoints_fn=endpoints,
                headers_fn=headers,
                client_factory=lambda **kwargs: client,
            )
        )
        self.assertEqual(result.kind, "accepted")
        self.assertEqual(result.provider_job_id, "managed-p-1")
        self.assertEqual(calls[0][0], "submit_args")
        self.assertEqual(len(calls), 1)
        self.assertEqual(client.stream_calls[0][0], "POST")
        self.assertEqual(client.stream_calls[0][1], "https://gateway.example/generations")
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_core_shape_is_checked_before_any_gateway_call(self) -> None:
        calls: list[str] = []

        class BadCore:
            pass

        with self.assertRaises(RuntimeError):
            self.provider_module._ManagedGatewayClient(
                BadCore(),
                endpoints_fn=lambda _: calls.append("endpoints"),
                headers_fn=lambda _: calls.append("headers"),
                client_factory=lambda **_: calls.append("client"),
            )
        self.assertEqual(calls, [])


    def test_managed_submit_requires_job_id_inside_details_only(self) -> None:
        calls = []

        class Core:
            def _submit_args(self, mode, args):
                return {"mode": mode, **args}

        body = b'{"id":"top-level-only"}'
        response = HostileAsyncResponse([body], content_length=len(body))
        client = HostileAsyncClient(response)

        result = run_async(
            self.provider_module.submit_managed(
                mode="text_to_video",
                args={"prompt": "exact"},
                client_request_id="managed-details",
                core=Core(),
                endpoints_fn=lambda _: {"base_url": "https://gateway.example"},
                headers_fn=lambda _: {"Authorization": "Bearer test"},
                client_factory=lambda **kwargs: client,
            )
        )
        self.assertEqual(result.kind, "malformed")
        self.assertIsNone(result.provider_job_id)
        self.assertEqual(result.reason_code, "submission_unknown")
        self.assertEqual(len(client.stream_calls), 1)
        self.assertTrue(response.closed)
        self.assertTrue(client.closed)

    def test_managed_submit_rejects_local_media_before_gateway_or_legacy_core(self) -> None:
        calls = []

        class Core:
            def _submit_args(self, mode, args):
                raise AssertionError("the core may only shape prepared media arguments")

            def _prepare_media(self, *args, **kwargs):
                raise AssertionError("Contract-3 media preparation must not be reached")

        result = run_async(
            self.provider_module.submit_managed(
                mode="image_to_video",
                args={"prompt": "move", "input_image": "C:\media\frame.png"},
                client_request_id="managed-local",
                core=Core(),
                endpoints_fn=lambda _: calls.append("endpoints"),
                headers_fn=lambda _: calls.append("headers"),
                client_factory=lambda **kwargs: calls.append("client"),
            )
        )
        self.assertEqual(result.kind, "refused")
        self.assertEqual(result.reason_code, "invalid_request")
        self.assertEqual(calls, [])

    def test_upload_managed_media_rejects_mime_outside_field_allowlist(self) -> None:
        data = b"pinned-image-bytes"
        resolved = type("Resolved", (), {"data": data, "mime": "video/mp4"})()
        uploader = mock.AsyncMock(return_value="nous-upload:one")
        with mock.patch("tools.image_source._finalize", return_value=resolved), mock.patch.object(
            self.provider_module,
            "managed_vendor_endpoints",
            return_value={"origin": "https://gateway.example", "upload_path": "/uploads"},
        ), mock.patch.object(
            self.provider_module, "build_managed_media_uploader", return_value=uploader
        ):
            with self.assertRaises(ValueError):
                run_async(
                    self.provider_module.upload_managed_media(
                        data=data,
                        permitted=("image",),
                        safe_suffix=".png",
                        client_request_id="managed-upload",
                    )
                )
        uploader.assert_not_awaited()

    def test_upload_managed_media_uploads_one_pinned_bytes_object_once(self) -> None:
        data = b"pinned-image-bytes"
        resolved = type("Resolved", (), {"data": data, "mime": "image/png"})()
        uploader = mock.AsyncMock(return_value="nous-upload:one")
        with mock.patch("tools.image_source._finalize", return_value=resolved) as finalize, mock.patch.object(
            self.provider_module,
            "managed_vendor_endpoints",
            return_value={"origin": "https://gateway.example", "upload_path": "/uploads"},
        ), mock.patch.object(
            self.provider_module, "build_managed_media_uploader", return_value=uploader
        ):
            result = run_async(
                self.provider_module.upload_managed_media(
                    data=data,
                    permitted=("image",),
                    safe_suffix=".png",
                    client_request_id="managed-upload",
                )
            )
        self.assertEqual(result, "nous-upload:one")
        finalize.assert_called_once_with(data, "", "pinned", "pinned-media.png", ("image",))
        uploader.assert_awaited_once_with(data, "image/png")

if __name__ == "__main__":
    unittest.main(verbosity=2)
