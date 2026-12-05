"""GMI Cloud request-queue adapter for Wan 3.0 (Film Suite Shoot).

Contract: ``the GMI provider contract``.

This module is loaded *unregistered* by ``plugin_api.py`` (via
``spec_from_file_location``), so it must stay standalone: no relative imports
and no ``@dataclass`` (dataclasses look the module up in ``sys.modules``).

Hard rules enforced here:

* Only ``MODEL_ID`` (``wan3.0-video``) is ever sent.  ``require_model`` refuses
  every other id, notably ``wan3.0-video-prime``.
* The API key is passed in by the caller, used only in the ``Authorization``
  header and never placed in an outcome, an exception text or a log line.
* ``watermark`` is always ``False``; ``prompt_extend`` defaults to ``False``.
* Output downloads are accepted only from ``https://storage.googleapis.com/``.
* Every failure becomes a finite outcome; raw provider bodies, URLs and keys
  never cross this boundary (provider error text is tidied first).
"""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import logging
import math
import re
import time
from collections.abc import Mapping
from typing import Any, Callable
from urllib.parse import quote, urlparse

PROVIDER_ID = "gmi-cloud"
TARGET_ID = "wan3-video"
MODEL_ID = "wan3.0-video"
API_BASE = "https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey"
DOWNLOAD_HOST = "storage.googleapis.com"
DOWNLOAD_PREFIX = "https://storage.googleapis.com/"
REQUEST_SCHEMA = "studio.generation-request/1"

RESOLUTIONS = ("480P", "720P", "1080P")
RATIOS = ("adaptive", "16:9", "9:16", "1:1", "4:3", "3:4")
DEFAULT_DURATION_SECONDS = 5
DEFAULT_RESOLUTION = "720P"
DEFAULT_RATIO = "adaptive"
MIN_DURATION_SECONDS = 2
MAX_DURATION_SECONDS = 30
MAX_TOTAL_SECONDS = 30
MAX_SEED = 2147483647
MAX_PROMPT_CHARS = 5000
MAX_NEGATIVE_PROMPT_CHARS = 500

IMAGE_MAX_BYTES = 10 * 1024 * 1024
VIDEO_MAX_BYTES = 50 * 1024 * 1024
AUDIO_MAX_BYTES = 10 * 1024 * 1024
_RESPONSE_LIMIT = 1024 * 1024
_MAX_WEBP_PIXELS = 40_000_000
_MAX_URL_CHARS = 4096
_REQUEST_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_HEX64 = re.compile(r"^[0-9a-f]{64}$")

# field -> (media kind, max items, payload key, sent as list)
MEDIA_FIELDS: Mapping[str, tuple[str, int, str, bool]] = {
    "first_frame": ("image", 1, "first_frame", False),
    "last_frame": ("image", 1, "last_frame", False),
    "reference_images": ("image", 10, "reference_image", True),
    "reference_videos": ("video", 5, "reference_video", True),
    "input_video": ("video", 1, "video", False),
    "audio": ("audio", 1, "audio_url", False),
}
SCALAR_FIELDS = frozenset(
    {"prompt", "negative_prompt", "duration_seconds", "resolution", "ratio", "seed", "prompt_extend"}
)
ARG_KEYS = frozenset(MEDIA_FIELDS) | SCALAR_FIELDS

# Local file suffixes accepted per media kind (checked before any network call).
LOCAL_SUFFIXES: Mapping[str, frozenset[str]] = {
    "image": frozenset({".png", ".jpg", ".jpeg", ".webp"}),
    "video": frozenset({".mp4"}),
    "audio": frozenset({".mp3", ".wav"}),
}
_UPLOAD_TYPES: Mapping[str, str] = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "mp4": "video/mp4",
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
}
_KIND_TYPES: Mapping[str, frozenset[str]] = {
    "image": frozenset({"png", "jpg"}),
    "video": frozenset({"mp4"}),
    "audio": frozenset({"mp3", "wav"}),
}

# Finite, artist-readable validation details.  No user data is ever formatted
# into these strings.
PROBLEMS: Mapping[str, str] = {
    "args": "The settings are not in the expected form.",
    "unknown_arg": "A setting is not supported by Wan 3.0.",
    "empty": "No prompt, picture, clip or sound.",
    "prompt": "The prompt must be text of at most 5000 characters.",
    "negative_prompt": "The avoid text must be at most 500 characters.",
    "duration": "Duration must be a whole number from 2 to 30 seconds.",
    "resolution": "Resolution must be 480P, 720P or 1080P.",
    "ratio": "Aspect must be adaptive, 16:9, 9:16, 1:1, 4:3 or 3:4.",
    "seed": "Seed must be a whole number from 0 to 2147483647.",
    "prompt_extend": "Prompt rewriting must be on or off.",
    "media_value": "A picture, clip or sound must be a local file or an https link.",
    "media_count": "Too many pictures or clips for one slot.",
    "media_type": "This file type is not supported for this slot.",
    "local_root": "Local files must sit in an approved folder.",
    "clip_length": "The clip to edit plus the new duration must stay within 30 seconds.",
    "clip_unreadable": "The clip to edit could not be read.",
}

CREDIT_MESSAGE = "GMI Cloud needs credit on the account"

_LOG = logging.getLogger("film_suite.gmi")


class GmiModelRefused(ValueError):
    """Raised when anything other than the pinned free model id is requested."""

    def __init__(self) -> None:
        super().__init__("only the pinned Wan 3.0 model id may be sent")


class GmiOutcome:
    """Finite provider outcome.  Plain class: the module is loaded unregistered.

    ``kind`` is one of ``accepted``, ``refused``, ``transport_error``,
    ``malformed``, ``queued``, ``running``, ``ready``, ``failed``,
    ``cancelled``, ``missing``.
    """

    __slots__ = ("kind", "status", "provider_job_id", "sample_url", "reason_code", "route_reason", "public_message")

    def __init__(
        self,
        kind: str,
        *,
        status: str | None = None,
        provider_job_id: str | None = None,
        sample_url: str | None = None,
        reason_code: str | None = None,
        route_reason: str | None = None,
        public_message: str | None = None,
    ) -> None:
        self.kind = kind
        self.status = status
        self.provider_job_id = provider_job_id
        self.sample_url = sample_url
        self.reason_code = reason_code
        self.route_reason = route_reason
        self.public_message = public_message

    def __repr__(self) -> str:  # never includes the sample URL
        return f"GmiOutcome(kind={self.kind!r}, reason_code={self.reason_code!r}, route_reason={self.route_reason!r})"


# --------------------------------------------------------------------------
# Model lock
# --------------------------------------------------------------------------

def require_model(model: Any) -> str:
    """Return ``MODEL_ID`` or raise.  Exact, case-sensitive comparison."""
    if type(model) is not str or model != MODEL_ID:
        raise GmiModelRefused()
    return MODEL_ID


def build_request_body(payload: Mapping[str, Any], model: str = MODEL_ID) -> dict[str, Any]:
    """The only constructor of the ``POST /requests`` body."""
    return {"model": require_model(model), "payload": dict(payload)}


# --------------------------------------------------------------------------
# Validation and mapping (pure)
# --------------------------------------------------------------------------

def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def is_https_url(value: Any) -> bool:
    if type(value) is not str or not value or len(value) > _MAX_URL_CHARS:
        return False
    if any(ch.isspace() for ch in value) or "\x00" in value:
        return False
    try:
        parsed = urlparse(value)
    except ValueError:
        return False
    return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username and not parsed.password


def media_values(args: Mapping[str, Any], field: str) -> list[Any]:
    """Return the slot's values as a list (empty slot -> [])."""
    value = args.get(field)
    if value is None:
        return []
    if isinstance(value, list):
        return list(value)
    return [value]


def _present_media(args: Mapping[str, Any]) -> bool:
    for field in MEDIA_FIELDS:
        for item in media_values(args, field):
            if type(item) is str and item.strip():
                return True
    return False


def normalized_resolution(value: Any) -> str | None:
    if type(value) is not str:
        return None
    upper = value.strip().upper()
    return upper if upper in RESOLUTIONS else None


def validate_args(args: Any, *, is_local: Callable[[str], bool], check_media: bool = True) -> str | None:
    """Return a ``PROBLEMS`` key, or ``None`` when the args are acceptable.

    Pure: no filesystem or network access.  Local paths are only classified
    here; confinement, existence and clip length are checked by the caller.
    ``check_media=False`` keeps the slot shape/count checks but skips the
    per-value check (used for identity args that carry path HMACs).
    """
    if not isinstance(args, Mapping):
        return "args"
    for key in args:
        if type(key) is not str or key not in ARG_KEYS:
            return "unknown_arg"
    prompt = args.get("prompt")
    if prompt is not None and (type(prompt) is not str or len(prompt) > MAX_PROMPT_CHARS):
        return "prompt"
    negative = args.get("negative_prompt")
    if negative is not None and (type(negative) is not str or len(negative) > MAX_NEGATIVE_PROMPT_CHARS):
        return "negative_prompt"
    duration = args.get("duration_seconds", DEFAULT_DURATION_SECONDS)
    if not _is_int(duration) or not MIN_DURATION_SECONDS <= duration <= MAX_DURATION_SECONDS:
        return "duration"
    if "resolution" in args and normalized_resolution(args["resolution"]) is None:
        return "resolution"
    if "ratio" in args and (type(args["ratio"]) is not str or args["ratio"] not in RATIOS):
        return "ratio"
    seed = args.get("seed")
    if seed is not None and (not _is_int(seed) or not 0 <= seed <= MAX_SEED):
        return "seed"
    if "prompt_extend" in args and type(args["prompt_extend"]) is not bool:
        return "prompt_extend"
    for field, (kind, maximum, _payload_key, as_list) in MEDIA_FIELDS.items():
        if field not in args or args[field] is None:
            continue
        raw = args[field]
        if as_list:
            if not isinstance(raw, list):
                return "media_value"
        elif isinstance(raw, list):
            return "media_value"
        values = media_values(args, field)
        if len(values) > maximum:
            return "media_count"
        for item in values:
            if type(item) is not str:
                return "media_value"
            if not item.strip():
                if as_list:
                    return "media_value"
                continue
            if not check_media:
                continue
            if is_local(item):
                suffix = _suffix(item)
                if suffix not in LOCAL_SUFFIXES[kind]:
                    return "media_type"
            elif not is_https_url(item):
                return "media_value"
    has_prompt = type(prompt) is str and bool(prompt.strip())
    if not has_prompt and not _present_media(args):
        return "empty"
    return None


def _suffix(value: str) -> str:
    tail = re.split(r"[\\/]", value)[-1]
    dot = tail.rfind(".")
    return tail[dot:].casefold() if dot > 0 else ""


def build_payload(args: Mapping[str, Any]) -> dict[str, Any]:
    """Map validated Shoot args (media already public URLs) to the GMI payload.

    Only fields the artist set are sent, except the ones whose GMI default
    differs from the Shoot contract: duration, resolution (GMI default 1080P),
    ratio, ``prompt_extend`` (GMI default true) and ``watermark`` (always
    false) are always explicit.
    """
    problem = validate_args(args, is_local=lambda _value: False)
    if problem is not None:
        raise ValueError(PROBLEMS[problem])
    payload: dict[str, Any] = {}
    prompt = args.get("prompt")
    if type(prompt) is str and prompt.strip():
        payload["prompt"] = prompt
    negative = args.get("negative_prompt")
    if type(negative) is str and negative.strip():
        payload["negative_prompt"] = negative
    for field, (_kind, _maximum, payload_key, as_list) in MEDIA_FIELDS.items():
        values = [item for item in media_values(args, field) if type(item) is str and item.strip()]
        if not values:
            continue
        payload[payload_key] = list(values) if as_list else values[0]
    payload["resolution"] = normalized_resolution(args.get("resolution", DEFAULT_RESOLUTION))
    payload["ratio"] = args.get("ratio", DEFAULT_RATIO)
    payload["duration"] = args.get("duration_seconds", DEFAULT_DURATION_SECONDS)
    if args.get("seed") is not None:
        payload["seed"] = args["seed"]
    payload["prompt_extend"] = bool(args.get("prompt_extend", False))
    payload["watermark"] = False
    return payload


def max_bytes_for(field: str) -> int:
    kind = MEDIA_FIELDS[field][0]
    return {"image": IMAGE_MAX_BYTES, "video": VIDEO_MAX_BYTES, "audio": AUDIO_MAX_BYTES}[kind]


# --------------------------------------------------------------------------
# Durable request identity (path-private; never contains GMI URLs)
# --------------------------------------------------------------------------

def _hash_root(key: bytes, canonical_root: str) -> str:
    return hmac.new(key, b"path\0" + canonical_root.encode("utf-8"), hashlib.sha256).hexdigest()


def build_request_identity(payload: Mapping[str, Any], *, key: bytes) -> tuple[str, str]:
    """Canonical request JSON and its SHA-256 for a Wan 3.0 request.

    ``payload.args`` must already carry path HMACs (64 hex) for local media;
    any remaining local-looking value is refused so a path can never reach the
    ledger.  ``approved_roots`` are canonical root strings and are HMAC'd here.
    """
    if not isinstance(key, bytes) or len(key) != 32:
        raise ValueError("identity key must be exactly 32 bytes")
    allowed = {"schema", "client_request_id", "provider_id", "target_id", "args", "approved_roots"}
    if not isinstance(payload, Mapping) or set(payload) - allowed:
        raise ValueError("request contains an unknown field")
    if payload.get("schema", REQUEST_SCHEMA) != REQUEST_SCHEMA:
        raise ValueError("schema is unsupported")
    if payload.get("provider_id") != PROVIDER_ID or payload.get("target_id") != TARGET_ID:
        raise ValueError("request is not a Wan 3.0 request")
    client_request_id = payload.get("client_request_id")
    if type(client_request_id) is not str or not client_request_id or client_request_id != client_request_id.strip() or len(client_request_id) > 256:
        raise ValueError("client_request_id is invalid")
    args = payload.get("args")
    if not isinstance(args, Mapping) or validate_args(args, is_local=lambda _value: False, check_media=False) is not None:
        raise ValueError("args are invalid")
    projected: dict[str, Any] = {}
    for name, value in args.items():
        if name in MEDIA_FIELDS:
            values = media_values(args, name)
            for item in values:
                if item.strip() and not (_HEX64.match(item) or is_https_url(item)):
                    raise ValueError("media identity must be a path HMAC or an https link")
            projected[name] = list(values) if isinstance(value, list) else value
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError("args must be finite")
        else:
            projected[name] = value
    roots = payload.get("approved_roots", [])
    if not isinstance(roots, (list, tuple)):
        raise ValueError("approved_roots must be a list")
    root_ids = []
    for root in roots:
        if type(root) is not str or not root:
            raise ValueError("approved_roots must contain canonical root strings")
        root_ids.append(_hash_root(key, root))
    document = {
        "schema": REQUEST_SCHEMA,
        "client_request_id": client_request_id,
        "provider_id": PROVIDER_ID,
        "target_id": TARGET_ID,
        "args": projected,
        "approved_roots": root_ids,
    }
    encoded = json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    if len(encoded.encode("utf-8")) > 1024 * 1024:
        raise ValueError("request_json exceeds 1 MiB")
    return encoded, hashlib.sha256(encoded.encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------
# Upload bytes
# --------------------------------------------------------------------------

def sniff_upload_type(data: bytes) -> str | None:
    """Return the GMI ``file_type`` for the bytes (``webp`` before conversion)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "mp4"
    if data.startswith(b"ID3") or (len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):
        return "mp3"
    return None


def webp_to_png(data: bytes) -> bytes:
    """Convert WebP bytes to PNG (GMI does not accept WebP)."""
    from PIL import Image  # local import: Pillow is only needed for WebP

    with Image.open(io.BytesIO(data)) as image:
        if image.format != "WEBP":
            raise ValueError("not a WebP picture")
        width, height = image.size
        if width <= 0 or height <= 0 or width * height > _MAX_WEBP_PIXELS:
            raise ValueError("picture size is out of bounds")
        image.seek(0)
        frame = image.convert("RGBA" if ("A" in image.getbands() or image.mode == "P") else "RGB")
        out = io.BytesIO()
        frame.save(out, format="PNG")
        return out.getvalue()


def prepare_upload(field: str, data: bytes) -> tuple[bytes, str, str]:
    """Return ``(bytes, file_type, content_type)`` for one slot's bytes."""
    if field not in MEDIA_FIELDS or not isinstance(data, (bytes, bytearray)):
        raise ValueError(PROBLEMS["media_type"])
    data = bytes(data)
    if not data or len(data) > max_bytes_for(field):
        raise ValueError(PROBLEMS["media_type"])
    kind = MEDIA_FIELDS[field][0]
    detected = sniff_upload_type(data)
    if detected == "webp" and kind == "image":
        data = webp_to_png(data)
        detected = "png"
    if detected not in _KIND_TYPES[kind]:
        raise ValueError(PROBLEMS["media_type"])
    return data, detected, _UPLOAD_TYPES[detected]


# --------------------------------------------------------------------------
# Output / error hygiene
# --------------------------------------------------------------------------

def is_allowed_download_url(url: Any) -> bool:
    if not is_https_url(url) or not url.startswith(DOWNLOAD_PREFIX):
        return False
    parsed = urlparse(url)
    return parsed.hostname == DOWNLOAD_HOST and parsed.port in (None, 443)


_URL_TEXT = re.compile(r"(?i)\b(?:https?|gs|s3|file)://\S+")
_BEARER_TEXT = re.compile(r"(?i)bearer\s+\S+")
_KEYLIKE_TEXT = re.compile(r"\b[A-Za-z0-9_\-]{32,}\b")
_PATH_TEXT = re.compile(r"(?:[A-Za-z]:[\\/]|\\\\)\S*")


def tidy_error(text: Any, *, secrets: tuple[str, ...] = ()) -> str | None:
    """Shorten provider error text for display; strip links, paths and keys."""
    if type(text) is not str:
        return None
    for secret in secrets:
        if secret:
            text = text.replace(secret, "")
    text = _URL_TEXT.sub("[link]", text)
    text = _BEARER_TEXT.sub("", text)
    text = _PATH_TEXT.sub("[file]", text)
    text = _KEYLIKE_TEXT.sub("[id]", text)
    text = " ".join(text.split())
    if not text:
        return None
    return text[:197] + "..." if len(text) > 200 else text


def _error_text(payload: Any) -> str | None:
    if not isinstance(payload, Mapping):
        return None
    for key in ("error", "message", "error_message", "failure_reason", "detail"):
        value = payload.get(key)
        if isinstance(value, str) and value.strip():
            return value
        if isinstance(value, Mapping):
            nested = _error_text(value)
            if nested:
                return nested
    outcome = payload.get("outcome")
    if isinstance(outcome, Mapping):
        return _error_text(outcome)
    return None


_MODERATION_TEXT = re.compile(r"(?i)moderat|inappropriate|sensitive|safety|content polic|data ?inspection|green ?net")


def failure_reason(text: str | None) -> str:
    if text and _MODERATION_TEXT.search(text):
        return "moderated"
    return "execution_failed"


# --------------------------------------------------------------------------
# HTTP client
# --------------------------------------------------------------------------

class _Response:
    __slots__ = ("status_code", "body")

    def __init__(self, status_code: int, body: bytes) -> None:
        self.status_code = status_code
        self.body = body

    def json(self) -> Any:
        try:
            return json.loads(self.body)
        except (ValueError, UnicodeDecodeError):
            return None


class GmiClient:
    """Small async client for the GMI request queue.

    ``client_factory`` returns an ``httpx.AsyncClient``-compatible async
    context manager (production: the SSRF-safe client; tests: a client over
    ``httpx.MockTransport``).  ``clock`` is monotonic seconds.
    """

    def __init__(
        self,
        *,
        api_key: str,
        client_factory: Callable[..., Any],
        base_url: str = API_BASE,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if type(api_key) is not str or not api_key.strip():
            raise ValueError("GMI Cloud key is missing")
        self._key = api_key.strip()
        self._factory = client_factory
        self._base = base_url.rstrip("/")
        self._clock = clock

    def __repr__(self) -> str:
        return "GmiClient()"

    def _secrets(self) -> tuple[str, ...]:
        return (self._key,)

    async def _send(
        self,
        method: str,
        url: str,
        *,
        json_body: Any = None,
        content: bytes | None = None,
        headers: Mapping[str, str] | None = None,
        authorized: bool = True,
        timeout: float = 30.0,
    ) -> _Response:
        import httpx

        request_headers: dict[str, str] = {"Accept": "application/json"} if authorized else {}
        if authorized:
            request_headers["Authorization"] = "Bearer " + self._key
        if headers:
            request_headers.update(headers)
        kwargs: dict[str, Any] = {"headers": request_headers}
        if json_body is not None:
            kwargs["json"] = json_body
        if content is not None:
            kwargs["content"] = content
        async with self._factory(
            timeout=httpx.Timeout(timeout, connect=min(10.0, timeout)), follow_redirects=False
        ) as client:
            async with client.stream(method, url, **kwargs) as response:
                chunks: list[bytes] = []
                total = 0
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    if total > _RESPONSE_LIMIT:
                        raise ValueError("response exceeds the bound")
                    chunks.append(bytes(chunk))
                return _Response(int(response.status_code), b"".join(chunks))

    # -- upload ------------------------------------------------------------

    async def upload(self, field: str, data: bytes, *, deadline: float) -> GmiOutcome | str:
        """Upload one slot's bytes; return the public URL or a refusal outcome.

        Nothing is generated here, so every failure is a definite refusal
        (never ``submission_unknown``).
        """
        try:
            body, file_type, content_type = prepare_upload(field, data)
        except Exception:
            return GmiOutcome("refused", reason_code="invalid_request", public_message=PROBLEMS["media_type"])
        remaining = deadline - self._clock()
        if remaining < 5:
            return GmiOutcome("refused", reason_code="unreachable")
        try:
            answer = await self._send(
                "POST", f"{self._base}/upload-url", json_body={"file_type": file_type}, timeout=min(30.0, remaining)
            )
        except Exception:
            _LOG.warning("gmi upload-url failed: transport")
            return GmiOutcome("refused", reason_code="unreachable")
        if answer.status_code in (401, 403):
            return GmiOutcome("refused", reason_code="auth_required")
        if answer.status_code == 402:
            return GmiOutcome("refused", reason_code="provider_refused", route_reason="credit_required", public_message=CREDIT_MESSAGE)
        if not 200 <= answer.status_code < 300:
            _LOG.warning("gmi upload-url refused: http %s", answer.status_code)
            return GmiOutcome("refused", reason_code="unreachable")
        payload = answer.json()
        upload_url = payload.get("upload_url") if isinstance(payload, Mapping) else None
        public_url = payload.get("public_url") if isinstance(payload, Mapping) else None
        if not is_allowed_download_url(upload_url) or not is_allowed_download_url(public_url):
            _LOG.warning("gmi upload-url answered an unexpected storage location")
            return GmiOutcome("refused", reason_code="unreachable")
        remaining = deadline - self._clock()
        if remaining < 5:
            return GmiOutcome("refused", reason_code="unreachable")
        try:
            put = await self._send(
                "PUT",
                upload_url,
                content=body,
                headers={"Content-Type": content_type},
                authorized=False,
                timeout=min(120.0, remaining),
            )
        except Exception:
            _LOG.warning("gmi upload PUT failed: transport")
            return GmiOutcome("refused", reason_code="unreachable")
        if not 200 <= put.status_code < 300:
            _LOG.warning("gmi upload PUT refused: http %s", put.status_code)
            return GmiOutcome("refused", reason_code="unreachable")
        _LOG.info("gmi upload ok: %s %s bytes", file_type, len(body))
        return public_url

    # -- submit ------------------------------------------------------------

    async def submit(self, payload: Mapping[str, Any], *, model: str = MODEL_ID) -> GmiOutcome:
        body = build_request_body(payload, model)  # raises for any other model id
        try:
            answer = await self._send("POST", f"{self._base}/requests", json_body=body, timeout=30.0)
        except Exception:
            # The request may or may not exist at GMI; GMI has no correlation
            # marker, so this can never be resolved and is never resent.
            _LOG.warning("gmi submit lost: transport")
            return GmiOutcome("transport_error", reason_code="submission_unknown")
        status = answer.status_code
        if 200 <= status < 300:
            data = answer.json()
            request_id = data.get("request_id") if isinstance(data, Mapping) else None
            if type(request_id) is not str or not _REQUEST_ID.match(request_id):
                _LOG.warning("gmi submit answered without a request id")
                return GmiOutcome("malformed", reason_code="submission_unknown")
            _LOG.info("gmi submit accepted: %s", request_id)
            return GmiOutcome("accepted", provider_job_id=request_id, status="queued")
        message = tidy_error(_error_text(answer.json()), secrets=self._secrets())
        _LOG.warning("gmi submit refused: http %s", status)
        if status == 402:
            return GmiOutcome("refused", reason_code="provider_refused", route_reason="credit_required", public_message=CREDIT_MESSAGE)
        if status in (401, 403):
            return GmiOutcome("refused", reason_code="auth_required", public_message=message)
        if status == 429:
            return GmiOutcome("refused", reason_code="rate_limited", public_message=message)
        if status in (400, 404, 409, 413, 415, 422):
            # Input refusals are ``invalid_request``: for this provider a
            # ledger ``provider_refused`` always means the 402 credit gate.
            return GmiOutcome("refused", reason_code="invalid_request", public_message=message)
        return GmiOutcome("malformed", reason_code="submission_unknown")

    # -- poll --------------------------------------------------------------

    async def poll(self, request_id: str) -> GmiOutcome:
        if type(request_id) is not str or not _REQUEST_ID.match(request_id):
            return GmiOutcome("malformed", reason_code="invalid_request")
        try:
            answer = await self._send("GET", f"{self._base}/requests/{quote(request_id, safe='')}", timeout=30.0)
        except Exception:
            return GmiOutcome("transport_error", reason_code="unreachable")
        if answer.status_code == 404:
            return GmiOutcome("missing", reason_code="job_lost")
        if not 200 <= answer.status_code < 300:
            # Rate limits, 5xx and auth hiccups are transient for a running take.
            return GmiOutcome("transport_error", reason_code="unreachable")
        data = answer.json()
        if not isinstance(data, Mapping):
            return GmiOutcome("transport_error", reason_code="unreachable")
        status = data.get("status")
        if status == "queued":
            return GmiOutcome("queued", status="queued")
        if status == "processing":
            return GmiOutcome("running", status="running")
        if status == "cancelled":
            return GmiOutcome("cancelled", status="cancelled", reason_code="cancelled")
        if status == "failed":
            text = _error_text(data)
            return GmiOutcome(
                "failed",
                reason_code=failure_reason(text),
                public_message=tidy_error(text, secrets=self._secrets()),
            )
        if status == "success":
            outcome = data.get("outcome")
            media = outcome.get("media_urls") if isinstance(outcome, Mapping) else None
            first = media[0] if isinstance(media, list) and media else None
            url = first.get("url") if isinstance(first, Mapping) else None
            if not is_allowed_download_url(url):
                _LOG.warning("gmi result is not on the allowed storage host")
                return GmiOutcome("malformed", reason_code="output_invalid")
            return GmiOutcome("ready", status="ready", sample_url=url)
        return GmiOutcome("transport_error", reason_code="unreachable")

    # -- health ------------------------------------------------------------

    async def model_health(self) -> tuple[str, str | None]:
        """Read-only ``GET /models/wan3.0-video``.  Never generates."""
        try:
            answer = await self._send("GET", f"{self._base}/models/{quote(MODEL_ID, safe='')}", timeout=20.0)
        except Exception:
            return "unreachable", "unreachable"
        if answer.status_code in (401, 403):
            return "misconfigured", "auth_required"
        if answer.status_code == 404:
            return "misconfigured", "missing_model"
        if not 200 <= answer.status_code < 300:
            return "unreachable", "unreachable"
        data = answer.json()
        if not isinstance(data, Mapping) or data.get("model", MODEL_ID) != MODEL_ID:
            return "unreachable", "unreachable"
        if data.get("status") != "active":
            return "unreachable", "unreachable"
        return "ready_static", None


__all__ = [
    "read_api_key",
    "API_BASE",
    "ARG_KEYS",
    "CREDIT_MESSAGE",
    "DOWNLOAD_PREFIX",
    "GmiClient",
    "GmiModelRefused",
    "GmiOutcome",
    "LOCAL_SUFFIXES",
    "MEDIA_FIELDS",
    "MODEL_ID",
    "PROBLEMS",
    "PROVIDER_ID",
    "TARGET_ID",
    "build_payload",
    "build_request_body",
    "build_request_identity",
    "is_allowed_download_url",
    "max_bytes_for",
    "media_values",
    "prepare_upload",
    "require_model",
    "sniff_upload_type",
    "tidy_error",
    "validate_args",
    "webp_to_png",
]


def read_api_key() -> str | None:
    """Read ``GMI_API_KEY`` from the Hermes environment (.env); never logged. Moved here from
    routes/generation/bootstrap_1.py (w20-cat: the paid credential is read only inside generation/paid/)."""
    import os

    value: Any = None
    try:
        from hermes_cli.config import get_env_value

        value = get_env_value("GMI_API_KEY")
    except Exception:  # noqa: BLE001 - fall back to the process environment
        value = os.environ.get("GMI_API_KEY")
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None
