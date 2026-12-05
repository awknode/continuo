"""FLUX 3 compatibility provider.

Wraps the existing private flux3 tool handlers behind a stable provider
surface so the dashboard routes do not call them directly.  Mode names,
argument names, handler invocation, save behavior, retry information, and
legacy receipt fields are preserved unchanged.

The generation package must remain independent of the dashboard directory
and of any global ``sys.path`` entry, so the real flux3 module is imported
lazily only when a caller constructs the provider without injecting one
(production routes inject the already-imported module).
"""

from __future__ import annotations

import os
import json
import hashlib
import inspect
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Mapping

from urllib.parse import quote

try:
    from ._managed_gateway_vendor import (
        build_managed_media_uploader,
        managed_gateway_auth_headers,
        managed_vendor_endpoints,
    )
except ImportError:
    # plugin_api.py loads this adapter as a top-level synthetic module.  The
    # dashboard loader registers the helper under this collision-safe name
    # before executing the provider; package tests use the relative import.
    from film_suite_flux3_provider_vendor import (
        build_managed_media_uploader,
        managed_gateway_auth_headers,
        managed_vendor_endpoints,
    )
from tools.url_safety import create_ssrf_safe_async_client

ASPECT_RATIOS = frozenset({"auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "9:21"})

_HANDLER_NAMES: dict[str, str] = {
    "text_to_video": "_handle_text_to_video",
    "image_to_video": "_handle_image_to_video",
    "keyframes_to_video": "_handle_keyframes_to_video",
    "video_continuation": "_handle_video_continuation",
}

_MODE_NAMES = frozenset(_HANDLER_NAMES)


class Flux3Provider:
    """Compatibility adapter over the private flux3 tool handlers."""

    def __init__(self, flux3_module: Any | None = None) -> None:
        self._flux3_module = flux3_module

    def _module(self) -> Any:
        if self._flux3_module is None:
            from tools import flux3_video_tool as flux3
            self._flux3_module = flux3
        return self._flux3_module

    @property
    def handlers(self) -> dict[str, Callable[[dict[str, Any]], str]]:
        module = self._module()
        return {mode: getattr(module, name) for mode, name in _HANDLER_NAMES.items()}

    def supports(self, mode: str) -> bool:
        return mode in _MODE_NAMES

    def validate(self, mode: str, args: dict[str, Any]) -> str | None:
        """Return a problem message for invalid arguments, else None.

        This is the single validation implementation for FLUX submit
        arguments; routes call it instead of duplicating the checks.
        """
        prompt = args.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            return "A prompt is required."

        ratio = args.get("aspect_ratio", "auto")
        if ratio not in ASPECT_RATIOS:
            return "Aspect ratio not supported."

        duration = args.get("duration", "auto")
        if duration != "auto" and (isinstance(duration, bool) or not isinstance(duration, int) or not 5 <= duration <= 20):
            return "Duration must be auto or a whole number from 5 to 20 seconds."
        if mode == "video_continuation" and duration != "auto" and duration > 15:
            return "A continuation segment can be at most 15 seconds."

        if args.get("resolution", "720p") != "720p":
            return "This model currently supports only 720p output."

        for name in ("generate_audio", "grounding"):
            value = args.get(name, True)
            if not isinstance(value, bool):
                return f"{name} must be true or false."

        seed = args.get("seed")
        if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 4294967295):
            return "Seed must be a whole number from 0 to 4,294,967,295."

        version = args.get("version")
        if version is not None and not isinstance(version, str):
            return "Version must be text."

        if mode == "image_to_video":
            if not isinstance(args.get("input_image"), str) or not args["input_image"].strip():
                return "Image-to-video needs one opening-frame image path or URL."
        elif mode == "keyframes_to_video":
            images = args.get("input_images")
            indices = args.get("keyframe_indices")
            if not isinstance(images, list) or not 1 <= len(images) <= 10 or not all(isinstance(x, str) and x.strip() for x in images):
                return "Keyframes need 1–10 image paths or URLs."
            if not isinstance(indices, list) or len(indices) != len(images):
                return "Supply exactly one frame index for each keyframe."
            if any(isinstance(i, bool) or not isinstance(i, int) or not 0 <= i <= 480 for i in indices):
                return "Each keyframe index must be a whole frame number from 0 to 480."
            if len(set(indices)) != len(indices):
                return "Each keyframe index must be unique."
            duration = args.get("duration", "auto")
            if duration != "auto" and any(i > duration * 24 for i in indices):
                return "A keyframe index exceeds duration × 24 frames."
        elif mode == "video_continuation":
            if not isinstance(args.get("input_video"), str) or not args["input_video"].strip():
                return "Video continuation needs one MP4 path or URL."
        return None

    async def submit(self, mode: str, args: dict[str, Any]) -> str:
        """Dispatch one submit to the exact private handler and return its receipt."""
        handler = self.handlers[mode]
        return await handler(args)

    async def poll(self, args: dict[str, Any]) -> str:
        """Dispatch a poll to the result handler and return its receipt."""
        module = self._module()
        return await module._handle_get_result(args)

    def poll_save_destination(self, save_to: str | None) -> str | None:
        """Turn a panel output folder into an explicit collision-free file path."""
        if not isinstance(save_to, str) or not save_to.strip():
            return None
        raw = save_to.strip()
        requested = Path(os.path.expanduser(raw))
        if requested.is_dir() or raw.endswith(("/", "\\")):
            return str(self.next_video_destination(requested))
        return raw

    @staticmethod
    def next_video_destination(directory: Path) -> Path:
        """Choose the first free default video name without an arbitrary ceiling."""
        candidate = directory / "video.mp4"
        if not candidate.exists():
            return candidate
        suffix = 2
        while True:
            candidate = directory / f"video-{suffix}.mp4"
            if not candidate.exists():
                return candidate
            suffix += 1


@dataclass(frozen=True)
class ManagedSubmitOutcome:
    kind: str
    provider_job_id: str | None
    status: str | None = None
    reason_code: str | None = None
    needs_reauth: bool = False


@dataclass(frozen=True)
class ManagedPollOutcome:
    kind: str
    status: str | None
    sample_url: str | None = None
    reason_code: str | None = None
    needs_reauth: bool = False


_MANAGED_MEDIA_FIELDS = frozenset({"input_image", "input_images", "input_video"})
_UPLOAD_PREFIX = "nous-upload:"
_REMOTE_PREFIXES = ("http://", "https://", "data:")
_MANAGED_STATUS_MAP = {
    "queued": "queued",
    "pending": "queued",
    "submitted": "queued",
    "accepted": "queued",
    "created": "queued",
    "waiting": "queued",
    "running": "running",
    "generating": "running",
    "executing": "running",
    "processing": "running",
    "in progress": "running",
    "ready": "ready",
    "completed": "ready",
    "complete": "ready",
    "success": "ready",
    "succeeded": "ready",
    "finished": "ready",
    "done": "ready",
    "error": "failed",
    "failed": "failed",
    "failure": "failed",
    "request moderated": "moderated",
    "content moderated": "moderated",
    "moderated": "moderated",
    "cancelled": "cancelled",
    "canceled": "cancelled",
}


def _managed_status(value: Any, *, required: bool) -> str | None:
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value or len(value) > 64:
        raise ValueError("managed gateway status is invalid")
    normalized = _MANAGED_STATUS_MAP.get(value.strip().casefold())
    if normalized is None:
        raise ValueError("managed gateway status is invalid")
    return normalized


def _opaque_upload_ref(value: Any) -> bool:
    return (
        isinstance(value, str)
        and value.startswith(_UPLOAD_PREFIX)
        and len(value) > len(_UPLOAD_PREFIX)
        and "\x00" not in value
        and "/" not in value
        and "\\" not in value
        and not any(character.isspace() for character in value)
    )


def _prepared_media_value(field: str, value: Any) -> bool:
    if value is None:
        return True
    values = value if field == "input_images" else (value,)
    if not isinstance(values, (list, tuple)):
        return False
    if field == "input_images" and not values:
        return False
    for item in values:
        if not isinstance(item, str):
            return False
        if _opaque_upload_ref(item) or item.lower().startswith(_REMOTE_PREFIXES):
            continue
        return False
    return True


def _contains_bytes(value: Any) -> bool:
    if isinstance(value, (bytes, bytearray, memoryview)):
        return True
    if isinstance(value, Mapping):
        return any(_contains_bytes(child) for child in value.values())
    if isinstance(value, (list, tuple)):
        return any(_contains_bytes(child) for child in value)
    return False


def _prepared_args(value: Any) -> bool:
    if not isinstance(value, Mapping) or _contains_bytes(value):
        return False
    for field in _MANAGED_MEDIA_FIELDS:
        if field in value and not _prepared_media_value(field, value[field]):
            return False
    return True


class _ManagedGatewayClient:
    """Bounded, dependency-injected Contract-4 gateway adapter."""

    _RESPONSE_LIMIT = 1024 * 1024

    def __init__(
        self,
        core: Any,
        endpoints_fn: Callable[[str], Any] = managed_vendor_endpoints,
        headers_fn: Callable[[Any], dict[str, str]] = managed_gateway_auth_headers,
        client_factory: Callable[..., Any] = create_ssrf_safe_async_client,
    ) -> None:
        if not callable(getattr(core, "_submit_args", None)):
            raise RuntimeError("managed core submit contract is unavailable")
        self.core = core
        self.endpoints_fn = endpoints_fn
        self.headers_fn = headers_fn
        self.client_factory = client_factory

    def _endpoints(self) -> dict[str, Any]:
        endpoints = self.endpoints_fn("bfl")
        if (
            not isinstance(endpoints, dict)
            or not isinstance(endpoints.get("base_url"), str)
            or not endpoints["base_url"].strip()
        ):
            raise RuntimeError("managed gateway endpoints are unavailable")
        return endpoints

    @classmethod
    def _declared_length(cls, response: Any) -> int | None:
        headers = getattr(response, "headers", None)
        if not isinstance(headers, Mapping):
            return None
        raw = headers.get("Content-Length")
        if raw is None:
            raw = headers.get("content-length")
        if raw is None:
            return None
        try:
            length = int(raw)
        except (TypeError, ValueError) as exc:
            raise ValueError("managed gateway response has an invalid content length") from exc
        if length < 0:
            raise ValueError("managed gateway response has an invalid content length")
        if length > cls._RESPONSE_LIMIT:
            raise ValueError("managed gateway response exceeds the response budget")
        return length

    @classmethod
    async def _read_body(cls, response: Any) -> bytes:
        declared = cls._declared_length(response)
        chunks: list[bytes] = []
        total = 0
        async for chunk in response.aiter_bytes():
            if not isinstance(chunk, (bytes, bytearray, memoryview)):
                raise ValueError("managed gateway response contains a non-byte chunk")
            chunk_bytes = bytes(chunk)
            next_total = total + len(chunk_bytes)
            if next_total > cls._RESPONSE_LIMIT:
                raise ValueError("managed gateway response exceeds the response budget")
            if declared is not None and next_total > declared:
                raise ValueError("managed gateway response exceeds its declared length")
            chunks.append(chunk_bytes)
            total = next_total
        if declared is not None and total != declared:
            raise ValueError("managed gateway response is truncated")
        return b"".join(chunks)

    @staticmethod
    def _payload(body: bytes) -> dict[str, Any]:
        try:
            payload = json.loads(body)
        except Exception as exc:
            raise ValueError("managed gateway response is not JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError("managed gateway response is not an object")
        return payload

    async def _request(self, method: str, url: str, *, body: dict[str, Any] | None, timeout_seconds: float) -> Any:
        headers = self.headers_fn(url)
        if not isinstance(headers, dict) or not headers:
            return None, "auth"
        headers = dict(headers)
        if method == "POST":
            headers["Content-Type"] = "application/json"
        import httpx

        timeout = httpx.Timeout(timeout_seconds, connect=10)
        async with self.client_factory(
            timeout=timeout, follow_redirects=False, max_redirects=5
        ) as client:
            if method == "POST":
                stream = client.stream(method, url, headers=headers, json=body)
            else:
                stream = client.stream(method, url, headers=headers)
            async with stream as response:
                body_bytes = await self._read_body(response)
                status_code = response.status_code
        return (status_code, body_bytes), None

    @staticmethod
    def _refusal(status_code: int, body: bytes) -> tuple[str, bool]:
        if status_code == 401:
            return "auth_required", True
        try:
            payload = _ManagedGatewayClient._payload(body)
            error = payload.get("error") if isinstance(payload, dict) else None
            message = error.get("message") if isinstance(error, dict) else None
            if isinstance(message, str) and message.strip():
                return "provider_refused", False
        except Exception:
            pass
        return "provider_refused", False

    async def submit(self, mode: str, args: dict[str, Any]) -> ManagedSubmitOutcome:
        try:
            endpoints = self._endpoints()
            url = f"{endpoints['base_url'].rstrip('/')}/generations"
            response, auth_failure = await self._request(
                "POST", url, body=self.core._submit_args(mode, args), timeout_seconds=180
            )
            if auth_failure:
                return ManagedSubmitOutcome("refused", None, reason_code="auth_required", needs_reauth=True)
            status_code, body = response
            if not isinstance(status_code, int) or status_code < 200 or status_code >= 300:
                if not isinstance(status_code, int) or status_code < 400:
                    return ManagedSubmitOutcome(
                        "malformed", None, reason_code="submission_unknown"
                    )
                reason, needs = self._refusal(status_code, body)
                return ManagedSubmitOutcome("refused", None, reason_code=reason, needs_reauth=needs)
            payload = self._payload(body)
            details = payload.get("details")
            provider_id = details.get("id") if isinstance(details, dict) else None
            if not isinstance(provider_id, str) or not provider_id.strip():
                return ManagedSubmitOutcome("malformed", None, reason_code="submission_unknown")
            status = _managed_status(details.get("status"), required=False)
            return ManagedSubmitOutcome("accepted", provider_id.strip(), status=status)
        except RuntimeError:
            return ManagedSubmitOutcome("transport_error", None, reason_code="submission_unknown")
        except Exception:
            return ManagedSubmitOutcome("malformed", None, reason_code="submission_unknown")

    async def poll(self, provider_job_id: str) -> ManagedPollOutcome:
        if not isinstance(provider_job_id, str) or not provider_job_id.strip():
            return ManagedPollOutcome("malformed", None, reason_code="invalid_request")
        try:
            endpoints = self._endpoints()
            url = f"{endpoints['base_url'].rstrip('/')}/generations/{quote(provider_job_id.strip(), safe='')}"
            response, auth_failure = await self._request("GET", url, body=None, timeout_seconds=60)
            if auth_failure:
                return ManagedPollOutcome("refused", None, reason_code="auth_required", needs_reauth=True)
            status_code, body = response
            if not isinstance(status_code, int) or status_code < 200 or status_code >= 300:
                if not isinstance(status_code, int) or status_code < 400:
                    return ManagedPollOutcome(
                        "malformed", None, reason_code="output_invalid"
                    )
                reason, needs = self._refusal(status_code, body)
                return ManagedPollOutcome("refused", None, reason_code=reason, needs_reauth=needs)
            payload = self._payload(body)
            details = payload.get("details")
            if not isinstance(details, dict):
                return ManagedPollOutcome("malformed", None, reason_code="output_invalid")
            status = _managed_status(details.get("status"), required=True)
            if status == "ready":
                result = details.get("result")
                sample = result.get("sample") if isinstance(result, dict) else None
                if not isinstance(sample, str) or not sample.startswith("https://"):
                    return ManagedPollOutcome("malformed", None, reason_code="output_invalid")
                return ManagedPollOutcome("accepted", "ready", sample_url=sample)
            return ManagedPollOutcome("accepted", status)
        except RuntimeError:
            return ManagedPollOutcome("transport_error", None, reason_code="unreachable")
        except Exception:
            return ManagedPollOutcome("malformed", None, reason_code="unreachable")


async def upload_managed_media(
    *, data: bytes, permitted: tuple[str, ...], safe_suffix: str, client_request_id: str
) -> str:
    """Validate pinned bytes once and return one opaque gateway upload ref."""
    if not isinstance(data, bytes) or not isinstance(client_request_id, str) or not client_request_id:
        raise ValueError("managed media is invalid")
    from tools.image_source import _finalize

    resolved = _finalize(data, "", "pinned", f"pinned-media{safe_suffix}", permitted)
    if getattr(resolved, "data", None) is not data:
        raise ValueError("managed media resolver copied the pinned bytes")
    mime = getattr(resolved, "mime", None)
    if not isinstance(mime, str) or not mime:
        raise ValueError("managed media MIME is invalid")
    if not any(mime.startswith(f"{kind}/") for kind in permitted):
        raise ValueError("managed media MIME is not permitted for this field")
    limit = 10 * 1024 * 1024 if "image" in mime else 50 * 1024 * 1024 if mime.startswith("video/") else 0
    if not limit or len(resolved.data) > limit:
        raise ValueError("managed media exceeds its provider bound")
    endpoints = managed_vendor_endpoints("bfl")
    if not isinstance(endpoints, dict):
        raise ValueError("managed media upload is unavailable")
    uploader = build_managed_media_uploader(endpoints.get("origin"), endpoints.get("upload_path"))
    if uploader is None:
        raise ValueError("managed media upload is unavailable")
    reference = uploader(resolved.data, resolved.mime)
    if inspect.isawaitable(reference):
        reference = await reference
    if not isinstance(reference, str) or not reference.startswith("nous-upload:"):
        raise ValueError("managed media upload returned an invalid reference")
    return reference


async def submit_managed(
    *, mode: str, args: dict[str, Any], client_request_id: str, core: Any | None = None,
    endpoints_fn: Callable[[str], Any] = managed_vendor_endpoints,
    headers_fn: Callable[[Any], dict[str, str]] = managed_gateway_auth_headers,
    client_factory: Callable[..., Any] = create_ssrf_safe_async_client,
) -> ManagedSubmitOutcome:
    if (
        not isinstance(mode, str)
        or not mode
        or not isinstance(client_request_id, str)
        or not client_request_id
        or not _prepared_args(args)
    ):
        return ManagedSubmitOutcome("refused", None, reason_code="invalid_request")
    if core is None:
        from tools import flux3_video_tool as core
    adapter = _ManagedGatewayClient(core, endpoints_fn, headers_fn, client_factory)
    return await adapter.submit(mode, args)


async def poll_managed(
    *, provider_job_id: str, core: Any | None = None,
    endpoints_fn: Callable[[str], Any] = managed_vendor_endpoints,
    headers_fn: Callable[[Any], dict[str, str]] = managed_gateway_auth_headers,
    client_factory: Callable[..., Any] = create_ssrf_safe_async_client,
) -> ManagedPollOutcome:
    if core is None:
        from tools import flux3_video_tool as core
    adapter = _ManagedGatewayClient(core, endpoints_fn, headers_fn, client_factory)
    return await adapter.poll(provider_job_id)


Flux3Provider.submit_managed = staticmethod(submit_managed)  # type: ignore[attr-defined]
Flux3Provider.poll_managed = staticmethod(poll_managed)  # type: ignore[attr-defined]
Flux3Provider.upload_managed_media = staticmethod(upload_managed_media)  # type: ignore[attr-defined]


__all__ = [
    "ASPECT_RATIOS",
    "Flux3Provider",
    "ManagedSubmitOutcome",
    "ManagedPollOutcome",
    "_ManagedGatewayClient",
    "upload_managed_media",
    "submit_managed",
    "poll_managed",
]
