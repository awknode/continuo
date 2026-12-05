#!/usr/bin/env python3
"""Read-only structural audit for legacy flux3.music/6 evidence.

This module deliberately uses only the standard library.  It audits the JSON
payload as persisted; it does not resolve, open, or otherwise inspect the
source_path embedded in that payload.
"""

from __future__ import annotations

import json
import math
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Mapping, Sequence


EXPECTED_SCHEMA = "flux3.music/6"
EXPECTED_TOP_LEVEL_KEYS = frozenset(
    {
        "schema",
        "source_path",
        "source_sha256",
        "duration",
        "sample_rate",
        "analyzed_at",
        "tempo_curve",
        "tempo_curve_raw",
        "tempo_curve_status",
        "tempo_global",
        "beats",
        "meter",
        "downbeats",
        "downbeat_confidence",
        "sections",
        "accents",
        "energy",
        "key",
        "mode",
        "key_confidence",
        "brightness",
        "peaks",
        "integer_spans",
        "identified_recording",
    }
)


class _InvalidJsonConstant(ValueError):
    pass


def _reject_json_constant(value: str) -> None:
    raise _InvalidJsonConstant(value)


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _is_string_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _decimal_places(value: Any) -> int | None:
    """Return decimal places represented by a finite JSON number."""
    if not _is_number(value):
        return None
    try:
        exponent = Decimal(str(value)).as_tuple().exponent
    except (InvalidOperation, ValueError):
        return None
    return max(0, -exponent) if isinstance(exponent, int) else None


def _sorted_keys(payload: Mapping[str, Any]) -> list[str]:
    # JSON object keys are strings.  Stringifying direct-call keys keeps audit
    # output deterministic without exposing any associated values.
    return sorted(str(key) for key in payload.keys())


def _error_result(payload: Any, message: str) -> dict[str, Any]:
    keys = _sorted_keys(payload) if isinstance(payload, Mapping) else []
    return {
        "ok": False,
        "reason_code": "invalid_music_evidence",
        "message": message,
        "top_level_keys": keys,
        "top_level_key_count": len(keys),
        "top_level_keys_exact": isinstance(payload, Mapping)
        and set(payload.keys()) == EXPECTED_TOP_LEVEL_KEYS,
    }


def _has_mapping_keys(value: Any, required: set[str]) -> bool:
    return isinstance(value, Mapping) and required.issubset(value.keys())


def _valid_identified_recording(value: Any) -> bool:
    if value is None:
        return True
    if not isinstance(value, Mapping):
        return False
    if set(value.keys()) != {"id", "title", "match", "evidence"}:
        return False
    return (
        isinstance(value["id"], str)
        and isinstance(value["title"], str)
        and isinstance(value["match"], str)
        and isinstance(value["evidence"], list)
    )


def _valid_nested_shape(payload: Mapping[str, Any]) -> bool:
    """Validate the persisted container types without normalizing variants."""
    string_fields = {"schema", "source_path", "source_sha256", "analyzed_at", "tempo_curve_status", "key", "mode"}
    if any(not isinstance(payload[field], str) for field in string_fields):
        return False
    if not isinstance(payload["source_sha256"], str) or len(payload["source_sha256"]) != 64:
        return False
    if any(character not in "0123456789abcdef" for character in payload["source_sha256"]):
        return False
    if not _is_number(payload["duration"]):
        return False
    if not isinstance(payload["sample_rate"], int) or isinstance(payload["sample_rate"], bool):
        return False
    if payload["sample_rate"] <= 0:
        return False
    if not _is_number(payload["downbeat_confidence"]) or not _is_number(payload["key_confidence"]):
        return False

    list_fields = {
        "tempo_curve",
        "tempo_curve_raw",
        "beats",
        "downbeats",
        "sections",
        "accents",
        "energy",
        "peaks",
        "integer_spans",
    }
    if any(not isinstance(payload[field], list) for field in list_fields):
        return False

    meter = payload["meter"]
    if not _has_mapping_keys(meter, {"value", "confidence", "assumed", "status", "source", "candidates", "regions"}):
        return False
    if not _is_number(meter["confidence"]):
        return False
    if not isinstance(meter["assumed"], bool):
        return False
    if not isinstance(meter["status"], str) or not isinstance(meter["source"], str):
        return False
    if not isinstance(meter["candidates"], list) or not isinstance(meter["regions"], list):
        return False

    brightness = payload["brightness"]
    if not _has_mapping_keys(brightness, {"hz", "normalized"}):
        return False
    if not _is_number(brightness["hz"]) or not _is_number(brightness["normalized"]):
        return False

    tempo_global = payload["tempo_global"]
    if not _has_mapping_keys(tempo_global, {"source", "bpm", "status", "confidence", "candidates"}):
        return False
    if not isinstance(tempo_global["source"], str) or not isinstance(tempo_global["status"], str):
        return False
    if not _is_number(tempo_global["bpm"]) or not _is_number(tempo_global["confidence"]):
        return False
    if not isinstance(tempo_global["candidates"], list):
        return False
    if not _valid_identified_recording(payload["identified_recording"]):
        return False
    return True


def _has_catalog_section_source(payload: Mapping[str, Any]) -> bool:
    sections = payload.get("sections")
    return isinstance(sections, list) and any(
        isinstance(row, Mapping) and "source" in row for row in sections
    )


def audit(payload_dict: dict[str, Any]) -> dict[str, Any]:
    """Return a neutral, deterministic audit report for one decoded payload."""
    if not isinstance(payload_dict, Mapping):
        return _error_result(payload_dict, "payload must be a JSON object")

    top_level_keys = _sorted_keys(payload_dict)
    top_level_keys_exact = set(payload_dict.keys()) == EXPECTED_TOP_LEVEL_KEYS
    common = {
        "top_level_keys": top_level_keys,
        "top_level_key_count": len(top_level_keys),
        "top_level_keys_exact": top_level_keys_exact,
    }
    if payload_dict.get("schema") != EXPECTED_SCHEMA:
        result = _error_result(payload_dict, "payload must be a complete flux3.music/6 object")
        result.update(common)
        return result
    if not top_level_keys_exact or not _valid_nested_shape(payload_dict):
        result = _error_result(payload_dict, "payload must be a complete flux3.music/6 object")
        result.update(common)
        return result

    duration_places = _decimal_places(payload_dict["duration"])
    catalog_overridden = _has_catalog_section_source(payload_dict)
    meter_source = payload_dict["meter"].get("source")
    tempo_source = payload_dict["tempo_global"].get("source")
    legacy_selected_claims_mixed = (
        catalog_overridden
        or meter_source == "recording_catalog"
        or tempo_source == "recording_catalog"
    )

    loss_flags = [
        "analyzed_at_removed",
        "application_projection_removed",
        "duration_rounded_to_milliseconds",
        "legacy_runtime_unrecorded",
        "legacy_stream_unpinned",
        "source_path_removed",
    ]
    if catalog_overridden:
        loss_flags.append("raw_signal_sections_lost_by_v6_override")
    if payload_dict["identified_recording"] is not None:
        loss_flags.append("catalog_details_absent_from_v6")
    if legacy_selected_claims_mixed:
        loss_flags.append("legacy_selected_claims_mixed")

    return {
        "ok": True,
        "schema": EXPECTED_SCHEMA,
        "top_level_keys": top_level_keys,
        "top_level_key_count": len(top_level_keys),
        "top_level_keys_exact": True,
        "source_path_present": True,
        "integer_spans": {
            "excluded": True,
            "status": "application-specific",
        },
        "catalog_overridden": catalog_overridden,
        "raw_signal_sections_lost_by_v6_override": catalog_overridden,
        "duration_rounding": {
            "at_most_3_decimals": duration_places is not None and duration_places <= 3,
            "stored_decimal_places": duration_places,
        },
        "legacy_default_audio_stream": {
            "pinned_stream": False,
            "selected": True,
        },
        "loss_flags": sorted(set(loss_flags)),
    }


def cache_directory_snapshot(directory: str | Path) -> dict[str, Any]:
    """List immediate cache entries and mtimes without changing the directory."""
    path = Path(directory)
    if not path.is_dir():
        return {"exists": False, "entries": []}
    entries = []
    for entry in path.iterdir():
        try:
            mtime_ns = entry.stat().st_mtime_ns
        except OSError:
            mtime_ns = None
        entries.append({"name": entry.name, "mtime_ns": mtime_ns})
    entries.sort(key=lambda item: item["name"])
    return {"exists": True, "entries": entries}


def _load_json(path: str | Path) -> Any:
    with Path(path).open("r", encoding="utf-8") as handle:
        return json.load(handle, parse_constant=_reject_json_constant)


def _print_result(result: Mapping[str, Any]) -> None:
    print(json.dumps(result, sort_keys=True, indent=2, separators=(",", ": ")))


def main(argv: Sequence[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 1:
        _print_result(
            {
                "ok": False,
                "reason_code": "invalid_arguments",
                "message": "expected exactly one JSON file argument",
            }
        )
        return 2
    try:
        payload = _load_json(args[0])
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError):
        _print_result(
            {
                "ok": False,
                "reason_code": "invalid_music_evidence",
                "message": "input was not valid JSON evidence",
            }
        )
        return 1
    result = audit(payload)
    _print_result(result)
    return 0 if result.get("ok") is True else 1


if __name__ == "__main__":
    raise SystemExit(main())
