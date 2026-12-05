"""Unit tests for generation/gmi_cloud_provider.py (fakes only, no network)."""

from __future__ import annotations

import asyncio
import importlib.util
import io
import json
import logging
import sys
import unittest
from pathlib import Path

import httpx

from tests.backend.helpers import add_hermes_agent_to_sys_path, repository_root

KEY = "gmi-test-key-0123456789abcdefABCDEF-secret"
BASE = "https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey"
STORAGE = "https://storage.googleapis.com/gmi-video-assests-prod"


def load_module():
    """Load the provider exactly like plugin_api: unregistered, standalone."""
    add_hermes_agent_to_sys_path()
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "generation" / "paid" / "gmi_cloud_provider.py"  # Changed by w20-cat: moved into generation/paid/
    spec = importlib.util.spec_from_file_location("gmi_provider_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert "gmi_provider_under_test" not in sys.modules
    return module


def run(coro):
    return asyncio.run(coro)


def png_bytes() -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (8, 6), (10, 20, 30)).save(out, format="PNG")
    return out.getvalue()


def webp_bytes(alpha: bool = False) -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGBA" if alpha else "RGB", (9, 7), (200, 10, 10, 128) if alpha else (200, 10, 10)).save(out, format="WEBP")
    return out.getvalue()


class FakeGmi:
    """Records requests; answers from a per-route script."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.routes: dict[tuple[str, str], list] = {}
        self.upload_counter = 0

    def on(self, method: str, path: str, *responses) -> None:
        self.routes.setdefault((method, path), []).extend(responses)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        url = str(request.url)
        if url.startswith(BASE):
            key = (request.method, url[len(BASE):])
        else:
            key = (request.method, url)
        script = self.routes.get(key)
        if not script:
            if key == ("POST", "/upload-url"):
                self.upload_counter += 1
                n = self.upload_counter
                return httpx.Response(
                    200,
                    json={
                        "upload_url": f"{STORAGE}/up-{n}?X-Goog-Signature=abc",
                        "public_url": f"{STORAGE}/up-{n}",
                    },
                )
            if request.method == "PUT" and url.startswith(STORAGE):
                return httpx.Response(200)
            raise AssertionError(f"unexpected request {request.method} {url}")
        answer = script.pop(0) if len(script) > 1 else script[0]
        if isinstance(answer, Exception):
            raise answer
        return answer

    def factory(self, **kwargs):
        kwargs.pop("follow_redirects", None)
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler), follow_redirects=False, **kwargs)


class LogCapture(logging.Handler):
    def __init__(self) -> None:
        super().__init__(level=logging.DEBUG)
        self.lines: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


class GmiProviderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.gmi = load_module()

    def setUp(self) -> None:
        self.fake = FakeGmi()
        self.client = self.gmi.GmiClient(api_key=KEY, client_factory=self.fake.factory, clock=lambda: 0.0)
        self.logs = LogCapture()
        logger = logging.getLogger("film_suite.gmi")
        logger.addHandler(self.logs)
        logger.setLevel(logging.DEBUG)
        self.addCleanup(logger.removeHandler, self.logs)

    def tearDown(self) -> None:
        for line in self.logs.lines:
            self.assertNotIn(KEY, line)

    # -- model lock ------------------------------------------------------

    def test_model_id_is_hard_pinned_to_the_free_model(self) -> None:
        self.assertEqual(self.gmi.MODEL_ID, "wan3.0-video")
        self.assertEqual(self.gmi.require_model("wan3.0-video"), "wan3.0-video")
        for other in ("wan3.0-video-prime", "WAN3.0-VIDEO", "wan3.0-video ", "wan2.6-t2v", "", None, 3):
            with self.subTest(model=other):
                with self.assertRaises(self.gmi.GmiModelRefused):
                    self.gmi.require_model(other)
                with self.assertRaises(self.gmi.GmiModelRefused):
                    self.gmi.build_request_body({"prompt": "x"}, other)

    def test_submit_refuses_prime_before_any_network_call(self) -> None:
        with self.assertRaises(self.gmi.GmiModelRefused):
            run(self.client.submit({"prompt": "x"}, model="wan3.0-video-prime"))
        self.assertEqual(self.fake.requests, [])

    def test_submit_sends_only_the_pinned_model(self) -> None:
        self.fake.on("POST", "/requests", httpx.Response(200, json={"request_id": "r-1", "status": "queued"}))
        outcome = run(self.client.submit({"prompt": "x", "watermark": False}))
        self.assertEqual(outcome.kind, "accepted")
        self.assertEqual(outcome.provider_job_id, "r-1")
        body = json.loads(self.fake.requests[0].content)
        self.assertEqual(body["model"], "wan3.0-video")
        self.assertEqual(set(body), {"model", "payload"})
        self.assertEqual(self.fake.requests[0].headers["Authorization"], "Bearer " + KEY)

    # -- payload mapping --------------------------------------------------

    def test_payload_maps_only_set_fields_with_contract_defaults(self) -> None:
        payload = self.gmi.build_payload({"prompt": "a quiet street"})
        self.assertEqual(
            payload,
            {
                "prompt": "a quiet street",
                "resolution": "720P",
                "ratio": "adaptive",
                "duration": 5,
                "prompt_extend": False,
                "watermark": False,
            },
        )

    def test_payload_maps_every_field_and_uppercases_resolution(self) -> None:
        args = {
            "prompt": "p",
            "negative_prompt": "blur",
            "first_frame": "https://x.example/a.png",
            "last_frame": "https://x.example/b.png",
            "reference_images": ["https://x.example/r1.png", "https://x.example/r2.png"],
            "reference_videos": ["https://x.example/v1.mp4"],
            "input_video": "https://x.example/in.mp4",
            "audio": "https://x.example/s.wav",
            "duration_seconds": 12,
            "resolution": "1080p",
            "ratio": "9:16",
            "seed": 2147483647,
            "prompt_extend": True,
        }
        payload = self.gmi.build_payload(args)
        self.assertEqual(
            payload,
            {
                "prompt": "p",
                "negative_prompt": "blur",
                "first_frame": "https://x.example/a.png",
                "last_frame": "https://x.example/b.png",
                "reference_image": ["https://x.example/r1.png", "https://x.example/r2.png"],
                "reference_video": ["https://x.example/v1.mp4"],
                "video": "https://x.example/in.mp4",
                "audio_url": "https://x.example/s.wav",
                "resolution": "1080P",
                "ratio": "9:16",
                "duration": 12,
                "seed": 2147483647,
                "prompt_extend": True,
                "watermark": False,
            },
        )
        self.assertIsInstance(payload["reference_image"], list)
        self.assertIsInstance(payload["reference_video"], list)

    def test_single_reference_is_still_sent_as_an_array(self) -> None:
        payload = self.gmi.build_payload({"prompt": "p", "reference_images": ["https://x.example/r.png"]})
        self.assertEqual(payload["reference_image"], ["https://x.example/r.png"])

    def test_empty_optional_fields_are_omitted(self) -> None:
        payload = self.gmi.build_payload(
            {"prompt": "p", "negative_prompt": "  ", "first_frame": "", "reference_images": [], "seed": None}
        )
        for key in ("negative_prompt", "first_frame", "reference_image", "seed", "last_frame", "video", "audio_url"):
            self.assertNotIn(key, payload)

    def test_watermark_is_always_false_and_cannot_be_requested(self) -> None:
        self.assertFalse(self.gmi.build_payload({"prompt": "p"})["watermark"])
        self.assertEqual(self.gmi.validate_args({"prompt": "p", "watermark": True}, is_local=lambda v: False), "unknown_arg")

    def test_last_frame_without_first_frame_is_allowed(self) -> None:
        self.assertIsNone(
            self.gmi.validate_args({"last_frame": "https://x.example/b.png"}, is_local=lambda v: False)
        )
        payload = self.gmi.build_payload({"last_frame": "https://x.example/b.png"})
        self.assertNotIn("prompt", payload)
        self.assertEqual(payload["last_frame"], "https://x.example/b.png")

    # -- validation limits --------------------------------------------------

    def test_validation_limits_are_finite_reasons(self) -> None:
        local = lambda v: v.startswith("C:")  # noqa: E731
        cases = {
            "empty": {"prompt": "   "},
            "prompt": {"prompt": "x" * 5001},
            "negative_prompt": {"prompt": "p", "negative_prompt": "x" * 501},
            "duration": {"prompt": "p", "duration_seconds": 31},
            "resolution": {"prompt": "p", "resolution": "4K"},
            "ratio": {"prompt": "p", "ratio": "21:9"},
            "seed": {"prompt": "p", "seed": 2147483648},
            "prompt_extend": {"prompt": "p", "prompt_extend": "yes"},
            "media_count": {"prompt": "p", "reference_images": [f"https://x.example/{i}.png" for i in range(11)]},
            "media_value": {"prompt": "p", "first_frame": "http://x.example/a.png"},
            "media_type": {"prompt": "p", "first_frame": "C:/pics/a.gif"},
            "unknown_arg": {"prompt": "p", "model": "wan3.0-video-prime"},
        }
        for expected, args in cases.items():
            with self.subTest(expected=expected):
                self.assertEqual(self.gmi.validate_args(args, is_local=local), expected)
                self.assertIn(expected, self.gmi.PROBLEMS)
        self.assertEqual(
            self.gmi.validate_args({"prompt": "p", "reference_videos": ["https://x/1.mp4"] * 6}, is_local=local),
            "media_count",
        )
        self.assertEqual(self.gmi.validate_args({"prompt": "p", "duration_seconds": 1}, is_local=local), "duration")
        self.assertEqual(self.gmi.validate_args({"prompt": "p", "duration_seconds": True}, is_local=local), "duration")
        self.assertEqual(self.gmi.validate_args({"prompt": "p", "first_frame": ["https://x/a.png"]}, is_local=local), "media_value")
        self.assertEqual(self.gmi.validate_args({"prompt": "p", "reference_images": "https://x/a.png"}, is_local=local), "media_value")
        self.assertIsNone(self.gmi.validate_args({"first_frame": "C:/pics/a.webp"}, is_local=local))
        self.assertIsNone(self.gmi.validate_args({"audio": "C:/s/a.mp3"}, is_local=local))
        self.assertEqual(self.gmi.validate_args({"audio": "C:/s/a.flac"}, is_local=local), "media_type")

    # -- upload ---------------------------------------------------------------

    def test_upload_png_posts_file_type_then_puts_bytes_with_content_type(self) -> None:
        data = png_bytes()
        result = run(self.client.upload("first_frame", data, deadline=600))
        self.assertEqual(result, f"{STORAGE}/up-1")
        post, put = self.fake.requests
        self.assertEqual((post.method, str(post.url)), ("POST", BASE + "/upload-url"))
        self.assertEqual(json.loads(post.content), {"file_type": "png"})
        self.assertEqual(post.headers["Authorization"], "Bearer " + KEY)
        self.assertEqual(put.method, "PUT")
        self.assertTrue(str(put.url).startswith(f"{STORAGE}/up-1?"))
        self.assertEqual(put.headers["Content-Type"], "image/png")
        self.assertNotIn("Authorization", put.headers)
        self.assertEqual(put.content, data)

    def test_upload_converts_webp_to_png(self) -> None:
        for alpha in (False, True):
            with self.subTest(alpha=alpha):
                self.fake.requests.clear()
                result = run(self.client.upload("reference_images", webp_bytes(alpha), deadline=600))
                self.assertTrue(result.startswith(STORAGE))
                post, put = self.fake.requests
                self.assertEqual(json.loads(post.content), {"file_type": "png"})
                self.assertEqual(put.headers["Content-Type"], "image/png")
                self.assertTrue(put.content.startswith(b"\x89PNG\r\n\x1a\n"))
                from PIL import Image

                with Image.open(io.BytesIO(put.content)) as image:
                    self.assertEqual(image.size, (9, 7))

    def test_upload_content_types_per_kind(self) -> None:
        jpg = b"\xff\xd8\xff\xe0" + b"j" * 64
        mp4 = b"\x00\x00\x00\x20ftypisom" + b"m" * 64
        mp3 = b"ID3\x04" + b"a" * 64
        wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"w" * 64
        for field, data, file_type, content_type in (
            ("first_frame", jpg, "jpg", "image/jpeg"),
            ("reference_videos", mp4, "mp4", "video/mp4"),
            ("input_video", mp4, "mp4", "video/mp4"),
            ("audio", mp3, "mp3", "audio/mpeg"),
            ("audio", wav, "wav", "audio/wav"),
        ):
            with self.subTest(field=field, file_type=file_type):
                self.fake.requests.clear()
                run(self.client.upload(field, data, deadline=600))
                post, put = self.fake.requests
                self.assertEqual(json.loads(post.content), {"file_type": file_type})
                self.assertEqual(put.headers["Content-Type"], content_type)

    def test_upload_refuses_wrong_kind_before_network(self) -> None:
        outcome = run(self.client.upload("audio", png_bytes(), deadline=600))
        self.assertEqual(outcome.kind, "refused")
        self.assertEqual(outcome.reason_code, "invalid_request")
        outcome = run(self.client.upload("first_frame", b"GIF89a....", deadline=600))
        self.assertEqual(outcome.reason_code, "invalid_request")
        self.assertEqual(self.fake.requests, [])

    def test_upload_rejects_storage_outside_the_allow_list(self) -> None:
        self.fake.on(
            "POST",
            "/upload-url",
            httpx.Response(200, json={"upload_url": "https://evil.example/u", "public_url": "https://evil.example/p"}),
        )
        outcome = run(self.client.upload("first_frame", png_bytes(), deadline=600))
        self.assertEqual(outcome.kind, "refused")
        self.assertEqual(len(self.fake.requests), 1)

    def test_upload_402_is_the_credit_gate(self) -> None:
        self.fake.on("POST", "/upload-url", httpx.Response(402, json={"error": "Insufficient credits."}))
        outcome = run(self.client.upload("first_frame", png_bytes(), deadline=600))
        self.assertEqual(outcome.route_reason, "credit_required")
        self.assertEqual(outcome.public_message, "GMI Cloud needs credit on the account")

    # -- submit ---------------------------------------------------------------

    def test_submit_402_maps_to_credit_reason_without_retry(self) -> None:
        self.fake.on(
            "POST",
            "/requests",
            httpx.Response(402, json={"error": "Insufficient credits. Please add more credits to your account."}),
        )
        outcome = run(self.client.submit(self.gmi.build_payload({"prompt": "p"})))
        self.assertEqual(outcome.kind, "refused")
        self.assertEqual(outcome.reason_code, "provider_refused")
        self.assertEqual(outcome.route_reason, "credit_required")
        self.assertEqual(outcome.public_message, "GMI Cloud needs credit on the account")
        self.assertEqual(len(self.fake.requests), 1)

    def test_submit_lost_response_is_submission_unknown(self) -> None:
        self.fake.on("POST", "/requests", httpx.ReadTimeout("lost"))
        outcome = run(self.client.submit({"prompt": "p"}))
        self.assertEqual(outcome.kind, "transport_error")
        self.assertEqual(outcome.reason_code, "submission_unknown")
        self.assertEqual(len(self.fake.requests), 1)

    def test_submit_other_answers(self) -> None:
        for status, body, kind, reason in (
            (200, {"status": "queued"}, "malformed", "submission_unknown"),
            (500, {"error": "boom"}, "malformed", "submission_unknown"),
            (401, {"error": "bad key " + KEY}, "refused", "auth_required"),
            (429, {"error": "slow down"}, "refused", "rate_limited"),
            (400, {"error": "Input should be '1080P'"}, "refused", "invalid_request"),
        ):
            with self.subTest(status=status):
                fake = FakeGmi()
                fake.on("POST", "/requests", httpx.Response(status, json=body))
                client = self.gmi.GmiClient(api_key=KEY, client_factory=fake.factory)
                outcome = run(client.submit({"prompt": "p"}))
                self.assertEqual((outcome.kind, outcome.reason_code), (kind, reason))
                self.assertNotIn(KEY, repr(outcome) + str(outcome.public_message))

    # -- poll -----------------------------------------------------------------

    def _poll(self, response) -> object:
        self.fake.routes.clear()
        self.fake.on("GET", "/requests/req-1", response)
        return run(self.client.poll("req-1"))

    def test_poll_maps_every_status(self) -> None:
        url = f"{STORAGE}/out/video.mp4"
        self.assertEqual(self._poll(httpx.Response(200, json={"status": "queued"})).kind, "queued")
        self.assertEqual(self._poll(httpx.Response(200, json={"status": "processing"})).kind, "running")
        ready = self._poll(
            httpx.Response(
                200,
                json={
                    "status": "success",
                    "outcome": {
                        "media_urls": [{"id": "0", "url": url}],
                        "thumbnail_image_url": f"{STORAGE}/out/t.jpg",
                        "processing_time_seconds": 186,
                    },
                },
            )
        )
        self.assertEqual((ready.kind, ready.status, ready.sample_url), ("ready", "ready", url))
        self.assertNotIn(url, repr(ready))
        failed = self._poll(
            httpx.Response(200, json={"status": "failed", "error": f"bad input at {STORAGE}/x.png with key {KEY}"})
        )
        self.assertEqual((failed.kind, failed.reason_code), ("failed", "execution_failed"))
        self.assertNotIn("storage.googleapis.com", failed.public_message)
        self.assertNotIn(KEY, failed.public_message)
        moderated = self._poll(httpx.Response(200, json={"status": "failed", "error": "Content inspection: inappropriate"}))
        self.assertEqual(moderated.reason_code, "moderated")
        cancelled = self._poll(httpx.Response(200, json={"status": "cancelled"}))
        self.assertEqual((cancelled.kind, cancelled.reason_code), ("cancelled", "cancelled"))
        self.assertEqual(self._poll(httpx.Response(404, json={})).kind, "missing")

    def test_poll_rate_limit_5xx_and_timeouts_are_transient(self) -> None:
        for response in (
            httpx.Response(429, json={}),
            httpx.Response(503, text="busy"),
            httpx.ConnectTimeout("t"),
            httpx.Response(200, text="not json"),
            httpx.Response(200, json={"status": "weird"}),
        ):
            with self.subTest(response=repr(response)):
                self.assertEqual(self._poll(response).kind, "transport_error")

    def test_poll_success_outside_the_download_allow_list_is_output_invalid(self) -> None:
        for url in (
            "https://evil.example/video.mp4",
            "http://storage.googleapis.com/x.mp4",
            "https://storage.googleapis.com.evil.example/x.mp4",
            "https://user@storage.googleapis.com/x.mp4",
            "https://storage.googleapis.com:8443/x.mp4",
            None,
        ):
            with self.subTest(url=url):
                outcome = self._poll(
                    httpx.Response(200, json={"status": "success", "outcome": {"media_urls": [{"id": "0", "url": url}]}})
                )
                self.assertEqual((outcome.kind, outcome.reason_code), ("malformed", "output_invalid"))

    def test_poll_refuses_malformed_request_ids_without_network(self) -> None:
        for request_id in ("", "../x", "a/b", "x" * 200, None):
            self.assertEqual(run(self.client.poll(request_id)).kind, "malformed")
        self.assertEqual(self.fake.requests, [])

    # -- health -----------------------------------------------------------------

    def test_model_health_reads_the_model_without_generating(self) -> None:
        self.fake.on("GET", "/models/wan3.0-video", httpx.Response(200, json={"model": "wan3.0-video", "status": "active"}))
        self.assertEqual(run(self.client.model_health()), ("ready_static", None))
        self.assertEqual([(r.method, str(r.url)) for r in self.fake.requests], [("GET", BASE + "/models/wan3.0-video")])
        for response, expected in (
            (httpx.Response(200, json={"model": "wan3.0-video", "status": "inactive"}), ("unreachable", "unreachable")),
            (httpx.Response(401, json={}), ("misconfigured", "auth_required")),
            (httpx.Response(404, json={}), ("misconfigured", "missing_model")),
            (httpx.ConnectError("x"), ("unreachable", "unreachable")),
        ):
            with self.subTest(expected=expected):
                self.fake.routes.clear()
                self.fake.on("GET", "/models/wan3.0-video", response)
                self.assertEqual(run(self.client.model_health()), expected)

    def test_missing_key_cannot_build_a_client(self) -> None:
        for key in ("", "   ", None):
            with self.assertRaises(ValueError) as caught:
                self.gmi.GmiClient(api_key=key, client_factory=self.fake.factory)
            self.assertNotIn("Bearer", str(caught.exception))

    # -- identity ---------------------------------------------------------------

    def test_request_identity_covers_media_hashes_and_refuses_paths(self) -> None:
        key = b"k" * 32
        base = {
            "schema": "studio.generation-request/1",
            "client_request_id": "c-1",
            "provider_id": "gmi-cloud",
            "target_id": "wan3-video",
            "args": {"prompt": "p", "first_frame": "a" * 64, "reference_images": ["b" * 64, "https://x.example/r.png"]},
            "approved_roots": ["C:\\root"],
        }
        request_json, request_hash = self.gmi.build_request_identity(base, key=key)
        parsed = json.loads(request_json)
        self.assertEqual(parsed["args"]["first_frame"], "a" * 64)
        self.assertNotIn("C:\\root", request_json)
        self.assertRegex(request_hash, r"^[0-9a-f]{64}$")
        changed = dict(base, args=dict(base["args"], first_frame="c" * 64))
        self.assertNotEqual(self.gmi.build_request_identity(changed, key=key)[1], request_hash)
        with self.assertRaises(ValueError):
            self.gmi.build_request_identity(dict(base, args={"prompt": "p", "first_frame": "C:\\root\\a.png"}), key=key)
        with self.assertRaises(ValueError):
            self.gmi.build_request_identity(dict(base, provider_id="flux3-managed"), key=key)

    # -- key hygiene ----------------------------------------------------------

    def test_key_never_appears_in_outcomes_reprs_or_logs(self) -> None:
        self.fake.on("POST", "/requests", httpx.Response(402, json={"error": "no credit for " + KEY}))
        self.fake.on("GET", "/requests/req-1", httpx.Response(200, json={"status": "failed", "error": "Bearer " + KEY}))
        outcomes = [
            run(self.client.submit({"prompt": "p"})),
            run(self.client.poll("req-1")),
            run(self.client.upload("first_frame", png_bytes(), deadline=600)),
        ]
        text = repr(self.client) + "".join(repr(o) + str(o.public_message) for o in outcomes if not isinstance(o, str))
        self.assertNotIn(KEY, text)
        self.assertNotIn(KEY, "\n".join(self.logs.lines))
        self.assertTrue(self.logs.lines)


if __name__ == "__main__":
    unittest.main()
