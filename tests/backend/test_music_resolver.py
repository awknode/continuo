from __future__ import annotations

import copy
import hashlib
import importlib
import importlib.util
import json
import sys
import unittest
from decimal import Context, Decimal, Inexact, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_EVEN, ROUND_HALF_UP, Rounded, getcontext, localcontext, setcontext
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MUSIC_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "music_core"
FIXTURE_DIR = ROOT / "tests" / "fixtures" / "music-v6"
PACKAGE_NAME = "film_suite_music_core_resolver_tests"
_SHA = "a" * 64


class _FloatWithDifferentFloat(float):
    def __new__(cls, stored_value: float, float_value: float):
        instance = super().__new__(cls, stored_value)
        instance._float_value = float_value
        return instance

    def __float__(self) -> float:
        return self._float_value

    def __str__(self) -> str:
        return str(self._float_value)

    # Keep float.__repr__ inherited: json.dumps uses it for float subclasses,
    # so canonical serialization still exposes the stored value.
    def __reduce_ex__(self, protocol: int):
        return type(self), (float.__float__(self), self._float_value)


def _load_package():
    for module_name in list(sys.modules):
        if module_name == PACKAGE_NAME or module_name.startswith(f"{PACKAGE_NAME}."):
            sys.modules.pop(module_name, None)
    package_spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        MUSIC_CORE_DIR / "__init__.py",
        submodule_search_locations=[str(MUSIC_CORE_DIR)],
    )
    if package_spec is None or package_spec.loader is None:
        raise ImportError(f"cannot load package from {MUSIC_CORE_DIR}")
    package = importlib.util.module_from_spec(package_spec)
    sys.modules[PACKAGE_NAME] = package
    package_spec.loader.exec_module(package)
    return package


_load_package()
contracts = importlib.import_module(f"{PACKAGE_NAME}.contracts")
import_v6_module = importlib.import_module(f"{PACKAGE_NAME}.import_v6")
resolver = importlib.import_module(f"{PACKAGE_NAME}.resolver")


def _fixture(name: str = "minimal-signal.json", *, catalog_record: object | None = None) -> dict:
    payload = json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))
    return import_v6_module.import_v6(payload, catalog_record=catalog_record)[0]


def _fixture_with_duration(duration: float) -> dict:
    payload = json.loads((FIXTURE_DIR / "minimal-signal.json").read_text(encoding="utf-8"))
    payload["duration"] = duration
    for field in ("tempo_curve", "tempo_curve_raw", "accents", "energy"):
        payload[field] = [row for row in payload[field] if row["time"] <= duration]
    for field in ("beats", "downbeats"):
        payload[field] = [value for value in payload[field] if value <= duration]
    payload["sections"] = [row for row in payload["sections"] if row["end"] <= duration]
    return import_v6_module.import_v6(payload)[0]


def _independent_regular_pulse_times(anchor: int | float, duration: int | float, bpm: int | float) -> tuple[list[Decimal], list[float], bytes]:
    """Build an independent pulse oracle from canonical JSON number text."""
    fresh_context = Context(prec=50, rounding=ROUND_HALF_EVEN)
    fresh_context.traps[Inexact] = False
    fresh_context.traps[Rounded] = False
    with localcontext(fresh_context):
        decimal_anchor = Decimal(contracts.canonical_json_bytes(anchor).decode("ascii"))
        decimal_duration = Decimal(contracts.canonical_json_bytes(duration).decode("ascii"))
        decimal_bpm = Decimal(contracts.canonical_json_bytes(bpm).decode("ascii"))
        delta = Decimal(60) / decimal_bpm
        first_k = int((-decimal_anchor / delta).to_integral_value(rounding=ROUND_CEILING))
        last_k = int(((decimal_duration - decimal_anchor) / delta).to_integral_value(rounding=ROUND_FLOOR))
        quantum = Decimal("0.000000001")
        decimal_times = [
            (decimal_anchor + Decimal(k) * delta).quantize(quantum, rounding=ROUND_HALF_EVEN)
            for k in range(first_k, last_k + 1)
        ]
        expected_times = [float(value) for value in decimal_times]
        expected_time_bytes = contracts.canonical_json_bytes(expected_times)
    return decimal_times, expected_times, expected_time_bytes


def _sha(value: object) -> str:
    return hashlib.sha256(contracts.canonical_json_bytes(value)).hexdigest()


def _body(**changes: object) -> dict:
    body = contracts.default_interpretation_body()
    for path, value in changes.items():
        target = body
        parts = path.split(".")
        for part in parts[:-1]:
            target = target[part]
        target[parts[-1]] = value
    return body


def _persisted(evidence: dict, body: dict, *, updated_at: str = "2026-08-28T00:00:00Z", revision: int = 1) -> dict:
    return contracts.build_interpretation(
        track_sha256=evidence["track_sha256"],
        scope={"kind": "scratch"},
        revision=revision,
        updated_at=updated_at,
        value=body,
    )


def _candidate(family: str, body: dict) -> dict:
    row = dict(body)
    row["candidate_id"] = ""
    row["candidate_id"] = f"{family}.{_sha({key: value for key, value in row.items() if key != 'candidate_id'})}"
    return row


def _with_tempo_candidates(evidence: dict, bodies: list[dict], *, status: str = "available") -> dict:
    result = copy.deepcopy(evidence)
    result["families"]["tempo"]["status"] = status
    result["families"]["tempo"]["candidates"] = [_candidate("tempo", body) for body in bodies]
    result["evidence_id"] = contracts.compute_evidence_id(result)
    return contracts.validate_evidence(result)


def _catalog_document(track_sha256: str, *, bpm: float = 120.0, meter: int = 4) -> dict:
    row = {
        "id": "recording-1",
        "title": "Song",
        "tempo": {"status": "fixed", "bpm": bpm, "candidates": [{"bpm": bpm, "relation": "primary"}]},
        "meter": {"status": "fixed", "value": meter},
        "structure": {"status": "artist_validated", "sections": [{"start": 0.0, "label": "Intro"}, {"start": 6.0, "label": "Chorus"}]},
        "evidence": [{"kind": "recording_metadata", "url": "https://example.com/catalog"}],
    }
    return {"schema": "flux3.known-recordings/1", "description": "catalog", "recordings": {track_sha256: row}}


def _catalog_evidence(*, bpm: float = 120.0, meter: int = 4) -> dict:
    payload = json.loads((FIXTURE_DIR / "minimal-signal.json").read_text(encoding="utf-8"))
    return import_v6_module.import_v6(payload, catalog_record=_catalog_document(payload["source_sha256"], bpm=bpm, meter=meter))[0]


def _section_body(section_id: str, start: float, end: float, label: str, status: str = "artist_draft") -> dict:
    return {"section_id": section_id, "start_seconds": start, "end_seconds": end, "label": label, "status": status}


def _large_integer_event_evidence() -> tuple[dict, int]:
    evidence = copy.deepcopy(_fixture())
    n = 2**54
    duration = n + 4
    evidence["analyzer"]["decoded_audio"]["duration_seconds"] = duration
    bucket_count = evidence["waveform"]["bucket_count"]
    evidence["waveform"]["estimated_effective_bucket_rate_hz"] = round(bucket_count / float(duration), 6)
    evidence["waveform"]["estimated_bucket_span_seconds"] = round(float(duration) / bucket_count, 6)

    def event(kind: str, ordinal: int, time_seconds: int) -> dict:
        return {
            "event_id": f"{kind}.{ordinal:06d}",
            "time_seconds": time_seconds,
            "source": "signal",
            "method": "large_integer_regression",
            "confidence": None,
        }

    evidence["families"]["beats"]["events"] = [
        event("beat", 1, n + 1),
        event("beat", 2, n),
        event("beat", 3, n + 4),
    ]
    evidence["families"]["downbeats"]["events"] = [event("downbeat", 1, n + 1)]
    identity = copy.deepcopy(evidence)
    identity["families"]["beats"]["events"] = [
        event("beat", 1, n),
        event("beat", 2, n + 1),
        event("beat", 3, n + 4),
    ]
    evidence["evidence_id"] = contracts.compute_evidence_id(identity)
    return evidence, n


def _large_integer_boundary_evidence() -> tuple[dict, int]:
    evidence, n = _large_integer_event_evidence()
    duration = n + 1
    evidence["analyzer"]["decoded_audio"]["duration_seconds"] = duration
    bucket_count = evidence["waveform"]["bucket_count"]
    evidence["waveform"]["estimated_effective_bucket_rate_hz"] = round(bucket_count / float(duration), 6)
    evidence["waveform"]["estimated_bucket_span_seconds"] = round(float(duration) / bucket_count, 6)
    evidence["families"]["beats"]["events"] = [evidence["families"]["beats"]["events"][0]]
    evidence["families"]["downbeats"]["events"] = [evidence["families"]["downbeats"]["events"][0]]
    evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
    return evidence, n


def _explicit_detected_evidence(
    duration: int | float,
    beat_times: list[int | float],
    downbeat_times: list[int | float],
) -> dict:
    evidence = _fixture_with_duration(duration) if duration <= 12 else _fixture()
    evidence["analyzer"]["decoded_audio"]["duration_seconds"] = duration
    bucket_count = evidence["waveform"]["bucket_count"]
    evidence["waveform"]["estimated_effective_bucket_rate_hz"] = round(bucket_count / float(duration), 6)
    evidence["waveform"]["estimated_bucket_span_seconds"] = round(float(duration) / bucket_count, 6)

    def event(kind: str, ordinal: int, time_seconds: int | float) -> dict:
        return {
            "event_id": f"{kind}.{ordinal:06d}",
            "time_seconds": time_seconds,
            "source": "signal",
            "method": "bounded_boundary_regression",
            "confidence": None,
        }

    evidence["families"]["beats"] = {
        "status": "available",
        "events": [event("beat", ordinal, time) for ordinal, time in enumerate(beat_times, 1)],
    }
    evidence["families"]["downbeats"] = {
        "status": "available",
        "events": [event("downbeat", ordinal, time) for ordinal, time in enumerate(downbeat_times, 1)],
        "family_confidence": None,
        "dependencies": [],
    }
    evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
    return contracts.validate_evidence(evidence)


class MusicResolverTests(unittest.TestCase):
    def test_resolver_validates_hostile_interpretation_before_mapping_comparisons(self) -> None:
        class EvilDict(dict):
            def __eq__(self, other):
                raise RuntimeError("hostile mapping equality")

            def __ne__(self, other):
                raise RuntimeError("hostile mapping inequality")

        def hostile(value):
            if isinstance(value, dict):
                return EvilDict({key: hostile(item) for key, item in dict.items(value)})
            if isinstance(value, list):
                return [hostile(item) for item in value]
            return value

        evidence = _fixture()
        with self.assertRaises(contracts.MusicContractError):
            resolver.resolve_music_map(evidence, EvilDict())

        result = resolver.resolve_music_map(evidence, hostile(contracts.default_interpretation_body()))
        self.assertEqual(result["interpretation"], {"scope": {"kind": "default"}, "revision": 0})

    def test_regular_grid_cardinality_uses_exact_authoritative_bounds(self) -> None:
        maximum = contracts._MAX_LIST
        self.assertEqual(resolver._regular_grid_cardinality(0, 10**12, 120), 2_000_000_000_001)
        self.assertEqual(resolver._regular_grid_cardinality(0, (maximum - 1) / 2, 120), maximum)
        self.assertEqual(resolver._regular_grid_cardinality(0, maximum / 2, 120), maximum + 1)

    def test_regular_grid_bounded_probe_preserves_absolute_pulse_phase(self) -> None:
        original_range = getattr(resolver, "range", None)
        original_cap = resolver._MAX_REGULAR_GRID_EVENTS
        resolver.range = lambda _first, _last: range(0, 2)
        resolver._MAX_REGULAR_GRID_EVENTS = resolver._regular_grid_cardinality(8388608.0, 8388610.0, 59.94)
        try:
            beats = resolver._regular_beats(8388608.0, 8388610.0, 59.94, "second", ["test:resolver"])
        finally:
            if original_range is None:
                del resolver.range
            else:
                resolver.range = original_range
            resolver._MAX_REGULAR_GRID_EVENTS = original_cap
        self.assertEqual([row["time_seconds"] for row in beats], [8388608.0, 8388609.001001])

    def test_preview_projects_authoritative_fields_without_persistence_metadata(self) -> None:
        evidence = _fixture()
        body = _body()

        preview = resolver.preview_music_map(evidence, body)

        self.assertEqual(
            list(preview),
            [
                "schema",
                "track_sha256",
                "evidence_id",
                "draft_fingerprint",
                "resolver",
                "duration_seconds",
                "tempo",
                "beats",
                "meter",
                "downbeats",
                "bars",
                "warnings",
            ],
        )
        self.assertEqual(preview["schema"], "studio.music-map-preview/1")
        self.assertEqual(preview["resolver"], {"id": "studio.music-map-resolver", "version": "2"})
        self.assertNotIn("map_id", preview)
        self.assertNotIn("interpretation", preview)

    def test_preview_rejects_relationally_invalid_interpretation(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
        })

        # The body is grammatically valid, but an authored fixed tempo must
        # choose an explicit detected-beat or regular-grid source. Preview
        # must reject the incompatible relation instead of falling back to
        # the Evidence beat sequence.
        self.assertEqual(
            contracts.validate_interpretation_body(
                body,
                duration_seconds=evidence["analyzer"]["decoded_audio"]["duration_seconds"],
            ),
            body,
        )
        with self.assertRaises(contracts.MusicContractError) as caught:
            resolver.preview_music_map(evidence, body)

        self.assertIn("fixed tempo requires explicit detected_beats or regular_grid", str(caught.exception))

    def test_preview_rejects_detected_beat_cap_before_copying_events(self) -> None:
        evidence = copy.deepcopy(_fixture())
        evidence["families"]["beats"]["events"] = evidence["families"]["beats"]["events"][:2]
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        original_cap = resolver._MAX_REGULAR_GRID_EVENTS
        resolver._MAX_REGULAR_GRID_EVENTS = 1
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, _body())
        finally:
            resolver._MAX_REGULAR_GRID_EVENTS = original_cap
        self.assertIn("beat", str(caught.exception))
        self.assertIn("cap", str(caught.exception))

    def test_bar_projection_rejects_over_cap_before_materializing_output(self) -> None:
        beats = [
            {"time_seconds": 0.0},
            {"time_seconds": 1.0},
        ]
        downbeats = [{"time_seconds": 0.0}]
        meter = {
            "status": "beats_per_bar_only",
            "beats_per_bar": 1,
            "regions": [],
        }
        original_cap = resolver._MAX_REGULAR_GRID_EVENTS
        resolver._MAX_REGULAR_GRID_EVENTS = 1
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver._bars(beats, downbeats, meter, 2.0, "quarter")
        finally:
            resolver._MAX_REGULAR_GRID_EVENTS = original_cap
        self.assertIn("bar", str(caught.exception))
        self.assertIn("cap", str(caught.exception))

    def test_preview_rejects_response_cap_before_resolving_timing(self) -> None:
        evidence = _fixture()
        original_cap = resolver._MAP_BYTES
        original_projection = resolver._resolve_timing_projection
        resolver._MAP_BYTES = 1
        resolver._resolve_timing_projection = lambda *_args: (_ for _ in ()).throw(
            AssertionError("timing projection was allocated")
        )
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, _body())
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._resolve_timing_projection = original_projection
        self.assertIn("Preview", str(caught.exception))
        self.assertIn("canonical bytes", str(caught.exception))

    def test_preview_rejects_known_timing_size_before_resolving(self) -> None:
        evidence = _fixture()
        original_cap = resolver._MAP_BYTES
        original_projection = resolver._resolve_timing_projection
        resolver._MAP_BYTES = 600
        resolver._resolve_timing_projection = lambda *_args: (_ for _ in ()).throw(
            AssertionError("timing projection was allocated")
        )
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, _body())
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._resolve_timing_projection = original_projection
        self.assertIn("Preview", str(caught.exception))
        self.assertIn("canonical bytes", str(caught.exception))

    def test_preview_rejects_exact_incremental_encoded_budget_before_resolving(self) -> None:
        evidence = _fixture()
        original_cap = resolver._MAP_BYTES
        original_projection = resolver._resolve_timing_projection
        resolver._MAP_BYTES = 5000
        resolver._resolve_timing_projection = lambda *_args: (_ for _ in ()).throw(
            AssertionError("timing projection was allocated")
        )
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, _body())
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._resolve_timing_projection = original_projection
        self.assertIn("Preview", str(caught.exception))
        self.assertIn("canonical bytes", str(caught.exception))

    def test_preview_runs_allocation_free_dry_run_before_materializing_timing(self) -> None:
        evidence = _fixture()
        body = _body()
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._build_timing_projection = wrapped_builder
        try:
            preview = resolver.preview_music_map(evidence, body)
        finally:
            resolver._build_timing_projection = original_builder

        self.assertTrue(preview["beats"])
        self.assertEqual(calls, [False, True])

    def test_preview_dry_run_rejects_before_materializing_oversized_timing(self) -> None:
        evidence = _fixture()
        original_cap = resolver._MAP_BYTES
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []
        resolver._MAP_BYTES = 5000

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._build_timing_projection = wrapped_builder
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, _body())
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._build_timing_projection = original_builder

        self.assertEqual(calls, [False])
        self.assertIn("Preview", str(caught.exception))
        self.assertIn("canonical bytes", str(caught.exception))

    def test_preview_budget_is_exact_at_canonical_byte_boundary(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5,
        })
        original_cap = resolver._MAP_BYTES
        expected = resolver.preview_music_map(evidence, body)
        exact_size = len(contracts.canonical_json_bytes(expected))
        try:
            resolver._MAP_BYTES = exact_size
            observed = resolver.preview_music_map(evidence, body)
            self.assertEqual(contracts.canonical_json_bytes(observed), contracts.canonical_json_bytes(expected))
            resolver._MAP_BYTES = exact_size - 1
            with self.assertRaises(contracts.MusicContractError):
                resolver.preview_music_map(evidence, body)
        finally:
            resolver._MAP_BYTES = original_cap

    def test_preview_event_time_seconds_cap_rejects_before_materialization(self) -> None:
        evidence = _fixture()
        body = _body()
        expected = resolver.preview_music_map(evidence, body)
        self.assertTrue(expected["beats"])
        self.assertIn("time_seconds", expected["beats"][0])
        exact_size = len(contracts.canonical_json_bytes(expected))
        original_cap = resolver._MAP_BYTES
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._MAP_BYTES = exact_size - 1
        resolver._build_timing_projection = wrapped_builder
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, body)
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._build_timing_projection = original_builder

        self.assertEqual(calls, [False])
        self.assertIn("Preview artifact exceeds", str(caught.exception))

    def test_preview_bar_number_cap_rejects_before_materialization(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 60,
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })
        expected = resolver.preview_music_map(evidence, body)
        self.assertTrue(expected["bars"])
        self.assertIn("number", expected["bars"][0])
        exact_size = len(contracts.canonical_json_bytes(expected))
        original_cap = resolver._MAP_BYTES
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._MAP_BYTES = exact_size - 1
        resolver._build_timing_projection = wrapped_builder
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, body)
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._build_timing_projection = original_builder

        self.assertEqual(calls, [False])
        self.assertIn("Preview artifact exceeds", str(caught.exception))

    def test_preview_bar_start_seconds_cap_rejects_before_materialization(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 60,
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })
        expected = resolver.preview_music_map(evidence, body)
        self.assertTrue(expected["bars"])
        self.assertIn("start_seconds", expected["bars"][0])
        exact_size = len(contracts.canonical_json_bytes(expected))
        original_cap = resolver._MAP_BYTES
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._MAP_BYTES = exact_size - 1
        resolver._build_timing_projection = wrapped_builder
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, body)
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._build_timing_projection = original_builder

        self.assertEqual(calls, [False])
        self.assertIn("Preview artifact exceeds", str(caught.exception))

    def test_preview_mixed_meter_region_id_cap_rejects_before_materialization(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        body["meter"]["regions"] = [
            {
                "region_id": "anchor",
                "start_seconds": 0.0,
                "end_seconds": 3.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "later",
                "start_seconds": 4.0171,
                "end_seconds": 9.0,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
        ]
        expected = resolver.preview_music_map(evidence, body)
        self.assertTrue(expected["bars"])
        self.assertTrue(any(row["meter_region_id"] is not None for row in expected["bars"]))
        exact_size = len(contracts.canonical_json_bytes(expected))
        original_cap = resolver._MAP_BYTES
        original_builder = resolver._build_timing_projection
        calls: list[bool] = []

        def wrapped_builder(*args, **kwargs):
            calls.append(kwargs.get("materialize"))
            return original_builder(*args, **kwargs)

        resolver._MAP_BYTES = exact_size - 1
        resolver._build_timing_projection = wrapped_builder
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.preview_music_map(evidence, body)
        finally:
            resolver._MAP_BYTES = original_cap
            resolver._build_timing_projection = original_builder

        self.assertEqual(calls, [False])
        self.assertIn("Preview artifact exceeds", str(caught.exception))

    def test_preview_regular_grid_accepts_exact_three_event_cap_and_rejects_four(self) -> None:
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "none",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.0,
        })
        original_cap = resolver._MAX_REGULAR_GRID_EVENTS
        resolver._MAX_REGULAR_GRID_EVENTS = 3
        try:
            accepted = resolver.preview_music_map(_fixture_with_duration(1.0), body)
            self.assertEqual(len(accepted["beats"]), 3)
            with self.assertRaises(contracts.MusicContractError):
                resolver.preview_music_map(_fixture_with_duration(1.5), body)
        finally:
            resolver._MAX_REGULAR_GRID_EVENTS = original_cap

    def test_preview_budget_counts_array_separators_exactly(self) -> None:
        floor = {"warnings": []}
        first = {"code": "first", "source_refs": []}
        second = {"code": "second", "source_refs": []}
        expected = {"warnings": [first, second]}
        budget = resolver._PreviewEncodedSizeBudget(
            floor,
            len(contracts.canonical_json_bytes(expected)) - 1,
        )

        budget.append("warnings", first)
        with self.assertRaises(contracts.MusicContractError):
            budget.append("warnings", second)

    def test_preview_budget_counts_single_source_ref_array_brackets_exactly(self) -> None:
        source_ref = "evidence:beat.000001"

        self.assertEqual(
            resolver._source_refs_encoded_size(source_ref),
            len(contracts.canonical_json_bytes([source_ref])),
        )

    def test_preview_matches_persisted_timing_and_fingerprints_complete_body(self) -> None:
        evidence = _fixture()
        body = _body()
        preview = resolver.preview_music_map(evidence, body)
        persisted = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            contracts.canonical_json_bytes(contracts.music_timing_projection(preview)),
            contracts.canonical_json_bytes(contracts.music_timing_projection(persisted)),
        )
        self.assertEqual(preview["draft_fingerprint"], _sha(body))
        self.assertEqual(preview, resolver.preview_music_map(copy.deepcopy(evidence), copy.deepcopy(body)))

        def _lyrics(*, text: str = "phase three", language: str | None = None, source: str = "artist") -> dict:
            return {
                "original_text": text,
                "language": language,
                "source": source,
                "text_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
                "lines": [],
                "words": [],
            }

        def _mixed_meter(*, region_id: str = "meter.artist", end_seconds: float = 4.5279) -> dict:
            body = _body(**{"meter.mode": "mixed"})
            body["meter"]["regions"] = [{
                "region_id": region_id,
                "start_seconds": 0.5108,
                "end_seconds": end_seconds,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            }]
            return body

        fingerprint_cases = [
            ("tempo.mode", _body(**{"tempo.mode": "no_pulse"})),
            ("tempo.selected_candidate_id", _body(**{
                "tempo.selected_candidate_id": evidence["families"]["tempo"]["candidates"][0]["candidate_id"],
            })),
            ("tempo.bpm", _body(**{
                "tempo.mode": "fixed",
                "tempo.bpm": 121.0,
                "tempo.grid_source": "detected_beats",
            })),
            ("tempo.beat_unit", _body(**{"tempo.beat_unit": "half"})),
            ("tempo.grid_source", _body(**{"tempo.grid_source": "detected_beats"})),
            ("tempo.confirmed_by_artist", _body(**{"tempo.confirmed_by_artist": True})),
            ("meter.mode", _body(**{"meter.mode": "none"})),
            ("meter.numerator", _body(**{
                "meter.mode": "fixed",
                "meter.numerator": 3,
                "meter.denominator": 4,
            })),
            ("meter.denominator", _body(**{
                "meter.mode": "fixed",
                "meter.numerator": 4,
                "meter.denominator": 8,
            })),
            ("meter.regions", _mixed_meter()),
            ("meter.confirmed_by_artist", _body(**{"meter.confirmed_by_artist": True})),
            ("downbeat.mode", _body(**{"downbeat.mode": "none"})),
            ("downbeat.anchor_seconds", _body(**{
                "downbeat.mode": "anchor",
                "downbeat.anchor_seconds": 0.5108,
            })),
            ("downbeat.confirmed_by_artist", _body(**{"downbeat.confirmed_by_artist": True})),
        ]

        changed = _body()
        changed["sections"] = [_section_body("artist", 0.0, 6.0, "Intro")]
        fingerprint_cases.append(("sections[0]", changed))

        changed = _body()
        changed["sections"] = [_section_body("artist-two", 0.0, 6.0, "Intro")]
        fingerprint_cases.append(("sections[0].section_id", changed))

        changed = _body()
        changed["sections"] = [_section_body("artist", 0.5, 6.0, "Intro")]
        fingerprint_cases.append(("sections[0].start_seconds", changed))

        changed = _body()
        changed["sections"] = [_section_body("artist", 0.0, 7.0, "Intro")]
        fingerprint_cases.append(("sections[0].end_seconds", changed))

        changed = _body()
        changed["sections"] = [_section_body("artist", 0.0, 6.0, "Verse")]
        fingerprint_cases.append(("sections[0].label", changed))

        changed = _body()
        changed["sections"] = [_section_body("artist", 0.0, 6.0, "Intro", "artist_confirmed")]
        fingerprint_cases.append(("sections[0].status", changed))

        changed = _body()
        changed["lyrics"] = _lyrics()
        fingerprint_cases.append(("lyrics", changed))

        changed = _body()
        changed["lyrics"] = _lyrics(text="phase four")
        fingerprint_cases.append(("lyrics.original_text + lyrics.text_sha256", changed))

        changed = _body()
        changed["lyrics"] = _lyrics(language="en")
        fingerprint_cases.append(("lyrics.language", changed))

        changed = _body()
        changed["lyrics"] = _lyrics(source="transcription_draft")
        fingerprint_cases.append(("lyrics.source", changed))

        changed = _body()
        changed["lyrics"] = _lyrics(text="phase three", language="de", source="transcription_draft")
        fingerprint_cases.append(("lyrics.text_sha256 + lyrics.language + lyrics.source", changed))

        fingerprints = {}
        for leaf, variant in fingerprint_cases:
            with self.subTest(leaf=leaf):
                preview = resolver.preview_music_map(evidence, variant)
                self.assertEqual(preview["draft_fingerprint"], _sha(variant))
                fingerprints[leaf] = preview["draft_fingerprint"]
        self.assertEqual(len(fingerprints), len(set(fingerprints.values())))

    def test_regular_grid_rejects_over_cap_before_materializing_any_beats(self) -> None:
        evidence = _fixture_with_duration(10**12)
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0,
            "meter.mode": "none",
        })
        original_range = getattr(resolver, "range", None)
        resolver.range = lambda *_args: (_ for _ in ()).throw(AssertionError("regular grid was materialized"))
        try:
            with self.assertRaises(contracts.MusicContractError) as caught:
                resolver.resolve_music_map(evidence, body)
        finally:
            if original_range is None:
                del resolver.range
            else:
                resolver.range = original_range
        self.assertIn("regular_grid", str(caught.exception))
        self.assertIn("event cap", str(caught.exception))

    def test_v2_phase_boundary_accepts_inclusive_one_microsecond_match(self) -> None:
        evidence = _explicit_detected_evidence(4, [1.000001, 2, 3, 4], [1.000001])
        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 1.0,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["bars"][0]["start_seconds"], 1.000001)
        self.assertEqual(contracts.validate_music_map(result), result)
        self.assertEqual(
            contracts.validate_interpretation_against_evidence(body, evidence, evidence["track_sha256"]),
            body,
        )

    def test_default_inherit_uses_neutral_input_without_synthetic_claims(self) -> None:
        result = resolver.resolve_music_map(_fixture(), None)
        self.assertEqual(result["interpretation"], {"scope": {"kind": "default"}, "revision": 0})
        self.assertEqual(result["tempo"]["grid_source"], "detected_beats")
        self.assertEqual(result["tempo"]["status"], "fixed")
        self.assertEqual(result["beats"][0]["source_refs"], ["evidence:beat.000001"])
        self.assertEqual(result["lyrics"], None)
        contracts.validate_music_map(result)

    def test_bare_interpretation_body_resolves_as_unsaved_default_projection(self) -> None:
        evidence = _fixture()
        body = contracts.default_interpretation_body()

        result = resolver.resolve_music_map(evidence, body)

        self.assertEqual(result, resolver.resolve_music_map(evidence, None))
        self.assertEqual(result["interpretation"], {"scope": {"kind": "default"}, "revision": 0})

    def test_resolver_and_validator_use_canonical_candidate_confidence_projection(self) -> None:
        evidence = _with_tempo_candidates(evidence=_fixture(), bodies=[
            {"bpm": 130.0, "relation": "detected", "source": "signal", "method": "canonical_confidence", "confidence": _FloatWithDifferentFloat(0.8, 0.1), "selected_for_grid": False},
            {"bpm": 120.0, "relation": "detected", "source": "signal", "method": "canonical_confidence", "confidence": 0.7, "selected_for_grid": False},
        ])
        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.0,
            "meter.mode": "none",
        })

        validated_body = contracts.validate_interpretation_against_evidence(body, evidence, evidence["track_sha256"])
        validated_evidence = contracts.validate_evidence(evidence)
        validator_bpm = contracts._effective_validation_bpm(validated_body, validated_evidence)
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(validator_bpm, 130.0)
        self.assertEqual(result["tempo"]["bpm"], validator_bpm)
        self.assertEqual(contracts.canonical_json_bytes(result["tempo"]["confidence"]), b"0.8")

    def test_deterministic_candidate_tie_break_uses_confidence_then_candidate_id(self) -> None:
        evidence = _with_tempo_candidates(evidence=_fixture(), bodies=[
            {"bpm": 111.0, "relation": "detected", "source": "signal", "method": "x", "confidence": 0.8, "selected_for_grid": False},
            {"bpm": 122.0, "relation": "detected", "source": "signal", "method": "y", "confidence": 0.8, "selected_for_grid": False},
        ])
        result = resolver.resolve_music_map(evidence, None)
        selected = min(evidence["families"]["tempo"]["candidates"], key=lambda row: row["candidate_id"])
        self.assertEqual(result["tempo"]["bpm"], selected["bpm"])
        self.assertIn(f"evidence:{selected['candidate_id']}", result["tempo"]["source_refs"])

    def test_fixed_bpm_grid_with_explicit_anchor_generates_regular_beats_and_bars(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5,
        })
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["grid_source"], "regular_grid")
        self.assertEqual(result["beats"][0]["time_seconds"], 0.0)
        self.assertTrue(result["bars"])
        self.assertEqual(result["bars"][0]["start_seconds"], 0.5)
        self.assertEqual(result["bars"][-1]["end_seconds"], result["duration_seconds"])

    def test_regular_grid_inclusive_single_pulse_at_duration_boundary(self) -> None:
        evidence = _fixture_with_duration(3.0)
        self.assertEqual(evidence["evidence_id"], contracts.compute_evidence_id(evidence))
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 20.0,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 1.5,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["duration_seconds"], 3.0)
        self.assertEqual(result["beats"], [{
            "event_id": "beat.000001",
            "time_seconds": 1.5,
            "source_refs": ["interpretation:downbeat.anchor_seconds", "map:tempo"],
        }])

    def test_regular_grid_without_anchor_is_withheld_with_exact_warning(self) -> None:
        evidence = copy.deepcopy(_fixture())
        evidence["families"]["downbeats"]["events"] = []
        evidence["families"]["downbeats"]["status"] = "unavailable"
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        body = _body(**{"tempo.mode": "fixed", "tempo.bpm": 120.0, "tempo.grid_source": "regular_grid"})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["beats"], [])
        self.assertIn({"code": "regular_grid_anchor_missing", "source_refs": ["interpretation:tempo.grid_source"]}, result["warnings"])

    def test_no_pulse_suppresses_beats_downbeats_and_bars(self) -> None:
        evidence = _fixture()
        body = _body(**{"tempo.mode": "no_pulse", "tempo.grid_source": "inherit", "downbeat.mode": "anchor", "downbeat.anchor_seconds": 0.5})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["status"], "no_pulse")
        self.assertEqual(result["beats"], [])
        self.assertEqual(result["downbeats"], [])
        self.assertEqual(result["bars"], [])
        self.assertNotIn("bar_math_withheld", {row["code"] for row in result["warnings"]})

    def test_inherited_non_bar_capable_meter_with_usable_pulses_suppresses_bar_warning(self) -> None:
        for meter_status in ("ambiguous", "unavailable"):
            with self.subTest(meter_status=meter_status):
                evidence = copy.deepcopy(_fixture())
                evidence["families"]["meter"]["status"] = meter_status
                evidence["families"]["meter"]["candidates"] = []
                evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
                result = resolver.resolve_music_map(evidence, None)

                self.assertEqual(result["meter"]["status"], meter_status)
                self.assertTrue(result["beats"])
                self.assertTrue(result["downbeats"])
                self.assertEqual(result["bars"], [])
                self.assertNotIn("bar_math_withheld", {row["code"] for row in result["warnings"]})

    def test_fixed_meter_with_effective_detected_beats_but_unavailable_downbeats_withholds_bar_math(self) -> None:
        evidence = copy.deepcopy(_fixture())
        evidence["families"]["downbeats"]["status"] = "unavailable"
        evidence["families"]["downbeats"]["events"] = []
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        body = _body(**{
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["tempo"]["grid_source"], "detected_beats")
        self.assertNotEqual(result["tempo"]["status"], "no_pulse")
        self.assertTrue(result["beats"])
        self.assertEqual(result["downbeats"], [])
        self.assertEqual(result["bars"], [])
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )

    def test_fixed_meter_with_unavailable_effective_beats_but_downbeat_withholds_bar_math(self) -> None:
        evidence = copy.deepcopy(_fixture())
        evidence["families"]["beats"]["status"] = "unavailable"
        evidence["families"]["beats"]["events"] = []
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        body = _body(**{
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertNotEqual(result["tempo"]["status"], "no_pulse")
        self.assertEqual(result["beats"], [])
        self.assertTrue(result["downbeats"])
        self.assertEqual(result["bars"], [])
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )

    def test_selected_candidate_precedes_signal_tie_break(self) -> None:
        evidence = _with_tempo_candidates(evidence=_fixture(), bodies=[
            {"bpm": 111.0, "relation": "detected", "source": "signal", "method": "x", "confidence": 0.99, "selected_for_grid": True},
            {"bpm": 122.0, "relation": "detected", "source": "signal", "method": "y", "confidence": 0.1, "selected_for_grid": False},
        ])
        selected_id = evidence["families"]["tempo"]["candidates"][1]["candidate_id"]
        body = _body(**{"tempo.selected_candidate_id": selected_id})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["bpm"], 122.0)
        self.assertIn("interpretation:tempo.selected_candidate_id", result["tempo"]["source_refs"])

    def test_invalid_candidate_falls_back_and_emits_only_allowed_selection_warning_ref(self) -> None:
        evidence = _fixture()
        body = _body(**{"tempo.selected_candidate_id": "tempo." + "b" * 64})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["bpm"], 119.92)
        self.assertEqual([row for row in result["warnings"] if row["code"] == "selected_candidate_missing"], [{"code": "selected_candidate_missing", "source_refs": ["interpretation:tempo.selected_candidate_id"]}])

    def test_catalog_precedence_requires_exact_recording_and_citation(self) -> None:
        evidence = _catalog_evidence(bpm=131.0, meter=4)
        result = resolver.resolve_music_map(evidence, None)
        self.assertEqual(result["tempo"]["bpm"], 131.0)
        self.assertIn("catalog:tempo", result["tempo"]["source_refs"])
        self.assertEqual(result["meter"]["status"], "beats_per_bar_only")
        self.assertIn("catalog:meter", result["meter"]["source_refs"])

    def test_cited_catalog_tempo_none_blocks_signal_fixed_fallback(self) -> None:
        evidence = _catalog_evidence(bpm=131.0)
        catalog = evidence["families"]["catalog_facts"]
        catalog["tempo"] = {"status": "none", "bpm": None, "candidates": []}
        catalog_body = dict(catalog)
        catalog_body.pop("catalog_snapshot_hash")
        catalog["catalog_snapshot_hash"] = _sha(catalog_body)
        signal_candidate = _candidate("tempo", {
            "bpm": 119.0,
            "relation": "detected",
            "source": "signal",
            "method": "test",
            "confidence": 0.99,
            "selected_for_grid": True,
        })
        evidence["families"]["tempo"]["status"] = "available"
        evidence["families"]["tempo"]["candidates"] = [signal_candidate]
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)

        result = resolver.resolve_music_map(evidence, None)

        self.assertEqual(result["tempo"]["status"], "unavailable")
        self.assertIsNone(result["tempo"]["bpm"])
        self.assertNotIn(f"evidence:{signal_candidate['candidate_id']}", result["tempo"]["source_refs"])

    def test_catalog_match_without_citations_cannot_override_signal_tempo(self) -> None:
        body = _body(**{
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.0,
            "meter.mode": "mixed",
            "meter.regions": [{
                "region_id": "meter.signal",
                "start_seconds": 0.500333556,
                "end_seconds": 2.0,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            }],
        })
        for status, bpm in (("fixed", 131.0), ("ambiguous", None)):
            with self.subTest(catalog_tempo_status=status):
                evidence = _catalog_evidence(bpm=131.0, meter=4)
                catalog = evidence["families"]["catalog_facts"]
                catalog["tempo"]["status"] = status
                catalog["tempo"]["bpm"] = bpm
                catalog["citations"] = []
                catalog_body = dict(catalog)
                catalog_body.pop("catalog_snapshot_hash")
                catalog["catalog_snapshot_hash"] = _sha(catalog_body)
                evidence["evidence_id"] = contracts.compute_evidence_id(evidence)

                result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

                self.assertEqual(result["tempo"]["bpm"], 119.92)
                self.assertTrue(any(ref.startswith("evidence:tempo.") for ref in result["tempo"]["source_refs"]))
                self.assertEqual(contracts.validate_interpretation_against_evidence(body, evidence, evidence["track_sha256"]), body)

    def test_signal_fallback_uses_v6_selected_for_grid_before_confidence(self) -> None:
        evidence = _with_tempo_candidates(evidence=_fixture(), bodies=[
            {"bpm": 111.0, "relation": "detected", "source": "signal", "method": "x", "confidence": 0.99, "selected_for_grid": False},
            {"bpm": 122.0, "relation": "detected", "source": "signal", "method": "y", "confidence": 0.1, "selected_for_grid": True},
        ])
        result = resolver.resolve_music_map(evidence, None)
        self.assertEqual(result["tempo"]["bpm"], 122.0)

    def test_regular_grid_v2_is_bidirectional_and_assigns_ids_after_sort(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 10.0,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["resolver"], {"id": "studio.music-map-resolver", "version": "2"})
        self.assertEqual(
            result["beats"],
            [
                {
                    "event_id": f"beat.{ordinal:06d}",
                    "time_seconds": (ordinal - 1) * 0.5,
                    "source_refs": ["interpretation:downbeat.anchor_seconds", "map:tempo"],
                }
                for ordinal in range(1, 26)
            ],
        )
        self.assertEqual(result["bars"], [{
            "bar_id": "bar.000001",
            "number": 1,
            "start_seconds": 10.0,
            "end_seconds": 12.0,
            "meter_region_id": None,
            "source_refs": ["map:downbeat.000001", "map:meter", "map:tempo"],
        }])

    def test_regular_grid_uses_conventional_pulses_without_frame_rate(self) -> None:
        evidence = _fixture()
        cases = (
            ("quarter", 4, 4),
            ("eighth", 6, 8),
            ("dotted_quarter", 6, 8),
        )
        expected_times = [index * 0.5 for index in range(25)]
        observed_times = []
        for beat_unit, numerator, denominator in cases:
            with self.subTest(beat_unit=beat_unit):
                body = _body(**{
                    "tempo.mode": "fixed",
                    "tempo.bpm": 120.0,
                    "tempo.beat_unit": beat_unit,
                    "tempo.grid_source": "regular_grid",
                    "meter.mode": "fixed",
                    "meter.numerator": numerator,
                    "meter.denominator": denominator,
                    "downbeat.mode": "anchor",
                    "downbeat.anchor_seconds": 0.0,
                })
                result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
                times = [row["time_seconds"] for row in result["beats"]]

                self.assertEqual(times, expected_times)
                observed_times.append(times)

        self.assertEqual(observed_times, [expected_times, expected_times, expected_times])

    def test_fixed_meter_whole_and_half_units_use_exact_rational_pulse_matrix(self) -> None:
        evidence = _fixture()
        for beat_unit, pulse_count in (("whole", 1), ("half", 2)):
            with self.subTest(beat_unit=beat_unit):
                body = _body(**{
                    "tempo.grid_source": "detected_beats",
                    "tempo.beat_unit": beat_unit,
                    "meter.mode": "fixed",
                    "meter.numerator": 4,
                    "meter.denominator": 4,
                    "downbeat.mode": "inherit",
                })
                result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
                expected_starts = [row["time_seconds"] for row in result["beats"][1::pulse_count]]

                self.assertEqual(result["bars"][0]["start_seconds"], expected_starts[0])
                self.assertEqual([row["start_seconds"] for row in result["bars"]], expected_starts)
                self.assertEqual(len(result["bars"]), len(expected_starts))
                self.assertTrue(all(row["meter_region_id"] is None for row in result["bars"]))
                self.assertTrue(all(
                    row["source_refs"] == ["map:downbeat.000001", "map:meter", "map:tempo"]
                    for row in result["bars"]
                ))

    def test_public_resolve_preserves_large_integer_event_order_and_one_whole_meter_bar(self) -> None:
        evidence, n = _large_integer_event_evidence()
        duration = n + 4
        validated = contracts.validate_evidence(copy.deepcopy(evidence))
        self.assertEqual(validated["analyzer"]["decoded_audio"]["duration_seconds"], duration)
        self.assertEqual(
            [row["time_seconds"] for row in validated["families"]["beats"]["events"]],
            [n, n + 1, n + 4],
        )

        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.beat_unit": "whole",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 1,
            "meter.denominator": 1,
            "downbeat.mode": "inherit",
        })
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            result["beats"],
            [
                {"event_id": "beat.000001", "time_seconds": n, "source_refs": ["evidence:beat.000001"]},
                {"event_id": "beat.000002", "time_seconds": n + 1, "source_refs": ["evidence:beat.000002"]},
                {"event_id": "beat.000003", "time_seconds": n + 4, "source_refs": ["evidence:beat.000003"]},
            ],
        )
        self.assertTrue(all(type(row["time_seconds"]) is int for row in result["beats"]))
        self.assertEqual(result["downbeats"], [{
            "event_id": "downbeat.000001",
            "time_seconds": n + 1,
            "source_refs": ["evidence:downbeat.000001"],
        }])
        self.assertEqual(result["bars"], [{
            "bar_id": "bar.000001",
            "number": 1,
            "start_seconds": n + 1,
            "end_seconds": n + 4,
            "meter_region_id": None,
            "source_refs": ["map:downbeat.000001", "map:meter", "map:tempo"],
        }])
        self.assertIs(type(result["bars"][0]["start_seconds"]), int)
        self.assertIs(type(result["bars"][0]["end_seconds"]), int)

    def test_public_resolve_accepts_exact_integer_duration_boundary_events(self) -> None:
        evidence, n = _large_integer_boundary_evidence()
        body = _body(**{"meter.mode": "none"})

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        duration = n + 1
        self.assertIs(type(result["duration_seconds"]), int)
        self.assertEqual(result["duration_seconds"], duration)
        self.assertEqual(result["beats"][0]["time_seconds"], duration)
        self.assertIs(type(result["beats"][0]["time_seconds"]), int)
        self.assertEqual(result["downbeats"][0]["time_seconds"], duration)
        self.assertIs(type(result["downbeats"][0]["time_seconds"]), int)
        self.assertEqual(result["bars"], [])

    def test_public_resolve_assigns_boundary_bar_one_to_later_authored_region(self) -> None:
        evidence = _explicit_detected_evidence(8, [0, 1, 2, 3, 4, 5, 6, 7, 8], [4])
        body = _body(**{
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 4,
        })
        body["meter"]["regions"] = [
            {
                "region_id": "before",
                "start_seconds": 0,
                "end_seconds": 4,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "after",
                "start_seconds": 4,
                "end_seconds": 7,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
        ]

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            [(row["number"], row["start_seconds"], row["end_seconds"], row["meter_region_id"]) for row in result["bars"]],
            [(1, 4, 7, "after")],
        )
        self.assertEqual(
            result["bars"][0]["source_refs"],
            ["interpretation:meter.region.after", "map:downbeat.000001", "map:meter", "map:tempo"],
        )
        self.assertTrue(all(row["start_seconds"] >= 4 for row in result["bars"]))
        self.assertTrue(all(row["start_seconds"] < 7 for row in result["bars"]))
        self.assertTrue(all(row["start_seconds"] < row["end_seconds"] for row in result["bars"]))

    def test_public_resolve_warns_for_invalid_pre_anchor_mixed_region_without_dropping_later_bars(self) -> None:
        evidence = _explicit_detected_evidence(
            7.0,
            [0.0, 0.5108, 1.0217, 1.5093, 2.0201, 2.531, 3.0186, 3.5294, 4.0171, 4.5279, 5.0155, 5.5263, 6.014, 6.5248],
            [0.5108, 1.5093, 2.531, 3.5294, 4.5279, 5.5263, 6.5248],
        )
        body = _body(**{
            "tempo.beat_unit": "dotted_quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        body["meter"]["regions"] = [
            {
                "region_id": "pre-invalid",
                "start_seconds": 0.0,
                "end_seconds": 0.4,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "anchor",
                "start_seconds": 0.4,
                "end_seconds": 3.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "later",
                "start_seconds": 4.5279,
                "end_seconds": 7.0,
                "numerator": 6,
                "denominator": 8,
                "confirmed_by_artist": True,
            },
        ]

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            [(row["number"], row["start_seconds"], row["end_seconds"], row["meter_region_id"]) for row in result["bars"]],
            [
                (1, 0.5108, 1.5093, "anchor"),
                (2, 1.5093, 2.531, "anchor"),
                (3, 2.531, 3.0, "anchor"),
                (4, 4.5279, 5.5263, "later"),
                (5, 5.5263, 6.5248, "later"),
                (6, 6.5248, 7.0, "later"),
            ],
        )
        self.assertEqual([row["bar_id"] for row in result["bars"]], [f"bar.{index:06d}" for index in range(1, 7)])
        self.assertNotIn("pre-invalid", {row["meter_region_id"] for row in result["bars"]})
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] != "bar_math_withheld"],
            [
                {"code": "legacy_evidence_loss", "source_refs": ["evidence:migration.loss_flags"]},
                {"code": "catalog_snapshot_absent", "source_refs": ["catalog:catalog_snapshot_hash"]},
            ],
        )

    def test_public_resolve_preserves_large_integer_anchor_membership_and_bar_bounds(self) -> None:
        n = 2**54
        duration = n + 1
        evidence = _explicit_detected_evidence(duration, [n, n + 1], [n])
        body = _body(**{
            "tempo.beat_unit": "whole",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 1,
            "meter.denominator": 1,
            "downbeat.mode": "inherit",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertIs(type(result["duration_seconds"]), int)
        self.assertEqual(result["duration_seconds"], duration)
        self.assertEqual([row["time_seconds"] for row in result["beats"]], [n, n + 1])
        self.assertTrue(all(type(row["time_seconds"]) is int for row in result["beats"]))
        self.assertEqual(
            [(row["start_seconds"], row["end_seconds"]) for row in result["bars"]],
            [(n, n + 1)],
        )
        self.assertIs(type(result["bars"][0]["start_seconds"]), int)
        self.assertIs(type(result["bars"][0]["end_seconds"]), int)

    def test_public_resolve_clamps_large_integer_mixed_bar_to_exclusive_region_end(self) -> None:
        n = 2**54
        duration = n + 4
        evidence = _explicit_detected_evidence(duration, [n, n + 2, n + 4], [n])
        body = _body(**{
            "tempo.beat_unit": "whole",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        body["meter"]["regions"] = [{
            "region_id": "large-tail",
            "start_seconds": n,
            "end_seconds": n + 1,
            "numerator": 1,
            "denominator": 1,
            "confirmed_by_artist": True,
        }]

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(len(result["bars"]), 1)
        self.assertEqual(result["bars"][0]["start_seconds"], n)
        self.assertEqual(result["bars"][0]["end_seconds"], n + 1)
        self.assertIs(type(result["bars"][0]["end_seconds"]), int)
        self.assertNotEqual(result["bars"][0]["end_seconds"], n + 2)

    def test_public_resolve_rejects_exact_reversed_large_integer_meter_region(self) -> None:
        evidence, n = _large_integer_event_evidence()
        body = _body(**{
            "meter.mode": "mixed",
            "meter.regions": [{
                "region_id": "meter.large",
                "start_seconds": n + 1,
                "end_seconds": n,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            }],
        })

        with self.assertRaises(ValueError) as caught:
            resolver.resolve_music_map(evidence, body)
        self.assertIn("start_seconds must be <= end_seconds", str(caught.exception))

    def test_copy_evidence_events_orders_large_integer_times_without_float_coercion(self) -> None:
        n = 2**54
        rows = [
            {"event_id": "beat.000001", "time_seconds": n + 1},
            {"event_id": "beat.000002", "time_seconds": n},
            {"event_id": "beat.000003", "time_seconds": n + 4},
        ]

        output = resolver._copy_evidence_events(rows, "beat")

        self.assertEqual([row["time_seconds"] for row in output], [n, n + 1, n + 4])
        self.assertEqual([row["event_id"] for row in output], ["beat.000001", "beat.000002", "beat.000003"])
        self.assertEqual([row["source_refs"] for row in output], [[
            "evidence:beat.000002",
        ], ["evidence:beat.000001"], ["evidence:beat.000003"]])

    def test_fixed_12_8_dotted_quarter_uses_exact_four_pulse_grouping_and_provenance(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.beat_unit": "dotted_quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 12,
            "meter.denominator": 8,
            "downbeat.mode": "inherit",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            [row["start_seconds"] for row in result["bars"]],
            [0.5108, 2.531, 4.5279, 6.5248, 8.5217, 10.5186],
        )
        self.assertEqual(len(result["bars"]), 6)
        self.assertEqual(result["bars"][-1]["end_seconds"], 12.0)
        self.assertEqual([row["bar_id"] for row in result["bars"]], [f"bar.{index:06d}" for index in range(1, 7)])
        self.assertEqual([row["number"] for row in result["bars"]], [1, 2, 3, 4, 5, 6])
        self.assertTrue(all(row["meter_region_id"] is None for row in result["bars"]))
        self.assertTrue(all(
            row["source_refs"] == ["map:downbeat.000001", "map:meter", "map:tempo"]
            for row in result["bars"]
        ))
        self.assertEqual(result["downbeats"][0]["source_refs"], ["evidence:downbeat.000001"])
        self.assertEqual(result["beats"][1]["source_refs"], ["evidence:beat.000002"])

    def test_inherited_beats_per_bar_only_uses_exact_four_pulse_grouping_and_provenance(self) -> None:
        evidence = _catalog_evidence(meter=4)

        result = resolver.resolve_music_map(evidence, None)
        expected_starts = [row["time_seconds"] for row in result["beats"][1::4]]

        self.assertEqual(result["meter"]["status"], "beats_per_bar_only")
        self.assertEqual(result["meter"]["beats_per_bar"], 4)
        self.assertEqual([row["start_seconds"] for row in result["bars"]], expected_starts)
        self.assertEqual(len(result["bars"]), len(expected_starts))
        self.assertTrue(all(row["meter_region_id"] is None for row in result["bars"]))
        self.assertTrue(all(
            row["source_refs"] == ["map:downbeat.000001", "map:meter", "map:tempo"]
            for row in result["bars"]
        ))

    def test_cited_catalog_neutral_meter_statuses_are_terminal_without_signal_grouping(self) -> None:
        for status in ("mixed", "ambiguous", "none"):
            with self.subTest(catalog_meter_status=status):
                evidence = _catalog_evidence(meter=4)
                signal_candidate = _candidate("meter", {
                    "beats_per_bar": 4,
                    "label": "4/4",
                    "source": "signal",
                    "method": "catalog_meter_boundary",
                    "confidence": 0.9,
                })
                evidence["families"]["meter"].update({"status": "available", "candidates": [signal_candidate]})
                catalog = evidence["families"]["catalog_facts"]
                catalog["meter"] = {"status": status, "value": None, "candidates": [], "regions": []}
                catalog_body = dict(catalog)
                catalog_body.pop("catalog_snapshot_hash")
                catalog["catalog_snapshot_hash"] = _sha(catalog_body)
                evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
                evidence = contracts.validate_evidence(evidence)

                result = resolver.resolve_music_map(evidence, None)
                self.assertEqual(result["meter"]["status"], status)
                self.assertIsNone(result["meter"]["beats_per_bar"])
                self.assertEqual(result["meter"]["regions"], [])
                self.assertEqual(result["bars"], [])
                self.assertIn("catalog:meter", result["meter"]["source_refs"])
                self.assertNotIn("bar_math_withheld", {row["code"] for row in result["warnings"]})
                self.assertEqual(contracts.validate_music_map(result), result)

    def test_regular_grid_uses_decimal_half_even_and_rejects_float_accumulation(self) -> None:
        evidence = _fixture()
        bpm = 127
        anchor = 0.027559058618110237
        duration = evidence["analyzer"]["decoded_audio"]["duration_seconds"]
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": bpm,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": anchor,
        })
        interpretation = _persisted(evidence, body)
        first = resolver.resolve_music_map(evidence, interpretation)
        second = resolver.resolve_music_map(copy.deepcopy(evidence), copy.deepcopy(interpretation))

        self.assertEqual(contracts.canonical_json_bytes(first), contracts.canonical_json_bytes(second))

        def canonical_number_text(value: int | float) -> str:
            return contracts.canonical_json_bytes(value).decode("ascii")

        with localcontext() as context:
            context.prec = 50
            decimal_bpm = Decimal(canonical_number_text(bpm))
            decimal_anchor = Decimal(canonical_number_text(anchor))
            decimal_duration = Decimal(canonical_number_text(duration))
            delta = Decimal(60) / decimal_bpm
            first_k = int((-decimal_anchor / delta).to_integral_value(rounding=ROUND_CEILING))
            last_k = int(((decimal_duration - decimal_anchor) / delta).to_integral_value(rounding=ROUND_FLOOR))
            quantum = Decimal("0.000000001")
            expected_decimal_times = [
                (decimal_anchor + Decimal(k) * delta).quantize(quantum, rounding=ROUND_HALF_EVEN)
                for k in range(first_k, last_k + 1)
            ]
            expected_times = [float(value if value != 0 else Decimal(0)) for value in expected_decimal_times]

        self.assertEqual([row["time_seconds"] for row in first["beats"]], expected_times)

        float_delta = 60.0 / float(canonical_number_text(bpm))
        current = float(canonical_number_text(anchor)) + first_k * float_delta
        accumulated_times = []
        for index in range(len(expected_times)):
            if index:
                current += float_delta
            accumulated_times.append(round(current, 9))
        self.assertTrue(any(
            Decimal(str(actual)) != expected
            for actual, expected in zip(accumulated_times, expected_decimal_times)
        ))

    def test_public_resolve_uses_precise_decimal_oracle_for_late_pulses(self) -> None:
        duration = 12.0
        bpm = 127
        anchor = 8.23129411417463
        evidence = _fixture_with_duration(duration)
        self.assertEqual(evidence["evidence_id"], contracts.compute_evidence_id(evidence))
        self.assertEqual(contracts.validate_evidence(copy.deepcopy(evidence)), evidence)
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": bpm,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": anchor,
        })

        decimal_times, expected_times, expected_time_bytes = _independent_regular_pulse_times(anchor, duration, bpm)
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        actual_times = [row["time_seconds"] for row in result["beats"]]

        self.assertEqual(actual_times, expected_times)
        self.assertEqual(contracts.canonical_json_bytes(actual_times), expected_time_bytes)
        self.assertEqual(decimal_times[23], Decimal("11.065939783"))
        self.assertEqual(result["beats"][23]["event_id"], "beat.000024")
        self.assertEqual(result["beats"][23]["time_seconds"], 11.065939783)

    def test_public_resolve_uses_canonical_bpm_text_for_subsecond_pulse(self) -> None:
        duration = 12.0
        bpm = 127.1
        anchor = 0.0009307636785995278
        evidence = _fixture_with_duration(duration)
        self.assertEqual(evidence["evidence_id"], contracts.compute_evidence_id(evidence))
        self.assertEqual(contracts.validate_evidence(copy.deepcopy(evidence)), evidence)
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": bpm,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": anchor,
        })

        decimal_times, expected_times, expected_time_bytes = _independent_regular_pulse_times(anchor, duration, bpm)
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        actual_times = [row["time_seconds"] for row in result["beats"]]

        self.assertEqual(actual_times, expected_times)
        self.assertEqual(contracts.canonical_json_bytes(actual_times), expected_time_bytes)
        self.assertEqual(decimal_times[1], Decimal("0.473000000"))
        self.assertEqual(result["beats"][1]["event_id"], "beat.000002")
        self.assertEqual(result["beats"][1]["time_seconds"], 0.473)
        self.assertEqual(contracts.canonical_json_bytes(result["beats"][1]["time_seconds"]), b"0.473")

    def test_public_resolve_excludes_pulses_beyond_exact_upper_duration(self) -> None:
        duration = 3.0000000005
        bpm = 127.1
        anchor = 1.5837922900357986
        evidence = _fixture_with_duration(duration)
        self.assertEqual(evidence["analyzer"]["decoded_audio"]["duration_seconds"], duration)
        self.assertEqual(evidence["evidence_id"], contracts.compute_evidence_id(evidence))
        self.assertEqual(contracts.validate_evidence(copy.deepcopy(evidence)), evidence)
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": bpm,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": anchor,
        })

        _, expected_times, expected_time_bytes = _independent_regular_pulse_times(anchor, duration, bpm)
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        actual_times = [row["time_seconds"] for row in result["beats"]]

        self.assertEqual(actual_times, expected_times)
        self.assertEqual(contracts.canonical_json_bytes(actual_times), expected_time_bytes)
        self.assertEqual(actual_times[-3:], [1.58379229, 2.055861527, 2.527930764])
        self.assertTrue(all(time <= duration for time in actual_times))
        self.assertNotIn(3.000000001, actual_times)

    def test_public_resolve_excludes_negative_pulses_at_exact_lower_bound(self) -> None:
        duration = 12.0
        bpm = 127.1
        anchor = 0.47206923622140046
        evidence = _fixture_with_duration(duration)
        self.assertEqual(evidence["evidence_id"], contracts.compute_evidence_id(evidence))
        self.assertEqual(contracts.validate_evidence(copy.deepcopy(evidence)), evidence)
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": bpm,
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": anchor,
        })

        _, expected_times, expected_time_bytes = _independent_regular_pulse_times(anchor, duration, bpm)
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        actual_times = [row["time_seconds"] for row in result["beats"]]

        self.assertEqual(actual_times, expected_times)
        self.assertEqual(contracts.canonical_json_bytes(actual_times), expected_time_bytes)
        self.assertTrue(all(time >= 0.0 for time in actual_times))
        self.assertEqual(result["beats"][0]["event_id"], "beat.000001")
        self.assertEqual(result["beats"][0]["time_seconds"], 0.472069236)

    def test_regular_grid_rounds_ties_with_half_even(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.1000000005,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            [row["time_seconds"] for row in result["beats"][:2]],
            [0.1, 0.6],
        )

    def test_regular_grid_retains_odd_nine_place_tie_with_half_even(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.1000000015,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["beats"][0]["time_seconds"], 0.100000002)

    def test_regular_grid_normalizes_authored_negative_zero_to_positive_zero(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": -0.0,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        first_time = result["beats"][0]["time_seconds"]
        canonical_first_beat = contracts.canonical_json_bytes(result["beats"][0]).decode("ascii")

        self.assertEqual(first_time, 0.0)
        self.assertEqual(first_time.hex(), "0x0.0p+0")
        self.assertIn('"time_seconds":0.0', canonical_first_beat)
        self.assertNotIn('"time_seconds":-0.0', canonical_first_beat)

    def test_regular_beats_fails_closed_when_nine_place_rounding_collides(self) -> None:
        self.assertEqual(
            resolver._regular_beats(0, 0.00000001, 120000000001, "quarter", []),
            [],
        )

    def test_regular_grid_isolated_from_ambient_decimal_context(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 127,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5,
        })
        interpretation = _persisted(evidence, body)
        expected = resolver.resolve_music_map(evidence, interpretation)
        original_context = getcontext().copy()
        try:
            ambient = getcontext()
            ambient.prec = 9
            ambient.rounding = ROUND_HALF_UP
            ambient.traps[Inexact] = True
            ambient.traps[Rounded] = True
            observed = resolver.resolve_music_map(evidence, interpretation)
        finally:
            setcontext(original_context)

        self.assertEqual(contracts.canonical_json_bytes(observed), contracts.canonical_json_bytes(expected))

    def test_regular_grid_uses_canonical_json_numeric_values_before_float_coercion(self) -> None:
        canonical_evidence = _fixture()
        adversarial_evidence = copy.deepcopy(canonical_evidence)
        adversarial_evidence["analyzer"]["decoded_audio"]["duration_seconds"] = _FloatWithDifferentFloat(12.0, 12.5)
        adversarial_evidence["waveform"]["estimated_effective_bucket_rate_hz"] = 200.5
        adversarial_evidence["waveform"]["estimated_bucket_span_seconds"] = 0.004988
        adversarial_evidence["evidence_id"] = contracts.compute_evidence_id(adversarial_evidence)
        raw_duration_value = adversarial_evidence["analyzer"]["decoded_audio"]["duration_seconds"]
        adversarial_evidence = contracts.validate_evidence(adversarial_evidence)
        canonical_body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 127.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5,
        })
        adversarial_body = copy.deepcopy(canonical_body)
        adversarial_body["tempo"]["bpm"] = _FloatWithDifferentFloat(127.0, 128.0)
        adversarial_body["downbeat"]["anchor_seconds"] = _FloatWithDifferentFloat(0.5, 0.6)

        anchor_value = adversarial_body["downbeat"]["anchor_seconds"]
        bpm_value = adversarial_body["tempo"]["bpm"]
        duration_value = adversarial_evidence["analyzer"]["decoded_audio"]["duration_seconds"]
        self.assertEqual(contracts.canonical_json_bytes(anchor_value), b"0.5")
        self.assertNotEqual(contracts.canonical_json_bytes(anchor_value).decode("ascii"), str(anchor_value))
        self.assertEqual(contracts.canonical_json_bytes(bpm_value), b"127.0")
        self.assertNotEqual(contracts.canonical_json_bytes(bpm_value).decode("ascii"), str(bpm_value))
        self.assertEqual(contracts.canonical_json_bytes(raw_duration_value), b"12.0")
        self.assertNotEqual(contracts.canonical_json_bytes(raw_duration_value).decode("ascii"), str(raw_duration_value))
        self.assertIs(type(duration_value), float)

        expected = resolver.resolve_music_map(canonical_evidence, _persisted(canonical_evidence, canonical_body))
        observed = resolver.resolve_music_map(adversarial_evidence, _persisted(adversarial_evidence, adversarial_body))

        self.assertEqual([row["time_seconds"] for row in observed["beats"]], [row["time_seconds"] for row in expected["beats"]])
        self.assertEqual(observed["downbeats"][0]["time_seconds"], 0.5)
        self.assertEqual(observed["tempo"]["bpm"], 127.0)
        self.assertEqual(contracts.canonical_json_bytes(observed["duration_seconds"]), b"12.0")

    def test_variable_tempo_does_not_emit_global_regular_grid(self) -> None:
        evidence = _fixture()
        body = _body(**{"tempo.mode": "variable", "tempo.grid_source": "regular_grid"})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["status"], "variable")
        self.assertEqual(result["beats"], [])
        self.assertFalse(any(row["time_seconds"] == 0.0 for row in result["beats"]))

    def test_cited_catalog_variable_tempo_is_terminal_and_rejects_regular_grid(self) -> None:
        evidence = _catalog_evidence()
        signal_candidate = _candidate("tempo", {
            "bpm": 120.0,
            "relation": "detected",
            "source": "signal",
            "method": "catalog_variable_boundary",
            "confidence": 0.8,
            "selected_for_grid": True,
        })
        evidence["families"]["tempo"].update({"status": "available", "candidates": [signal_candidate]})
        catalog = evidence["families"]["catalog_facts"]
        catalog["tempo"] = {"status": "variable", "bpm": None, "candidates": []}
        catalog_body = dict(catalog)
        catalog_body.pop("catalog_snapshot_hash")
        catalog["catalog_snapshot_hash"] = _sha(catalog_body)
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        body = _body(**{
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "inherit",
            "meter.mode": "none",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["tempo"]["status"], "variable")
        self.assertIsNone(result["tempo"]["bpm"])
        self.assertEqual(result["tempo"]["grid_source"], "regular_grid")
        self.assertEqual(result["beats"], [])
        with self.assertRaises(contracts.MusicContractError):
            contracts.validate_interpretation_against_evidence(body, evidence, evidence["track_sha256"])

    def test_fixed_mixed_none_meter_modes_have_exact_claim_shapes(self) -> None:
        evidence = _fixture()
        cases = {
            "fixed": {"mode": "fixed", "numerator": 4, "denominator": 4, "regions": []},
            "mixed": {"mode": "mixed", "numerator": None, "denominator": None, "regions": [{"region_id": "region-a", "start_seconds": 0.0, "end_seconds": 6.0, "numerator": 4, "denominator": 4, "confirmed_by_artist": True}]},
            "none": {"mode": "none", "numerator": None, "denominator": None, "regions": []},
        }
        for mode, meter in cases.items():
            with self.subTest(mode=mode):
                body = _body()
                body["meter"] = {**meter, "confirmed_by_artist": mode != "none"}
                result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
                self.assertEqual(result["meter"]["status"], mode)
                if mode == "fixed":
                    self.assertEqual((result["meter"]["numerator"], result["meter"]["denominator"]), (4, 4))
                elif mode == "mixed":
                    self.assertEqual(len(result["meter"]["regions"]), 1)
                else:
                    self.assertEqual((result["meter"]["beats_per_bar"], result["meter"]["regions"]), (None, []))
                    self.assertNotIn("bar_math_withheld", {row["code"] for row in result["warnings"]})

    def test_downbeat_anchor_is_an_effective_artist_event_and_phase(self) -> None:
        evidence = _fixture()
        body = _body(**{"downbeat.mode": "anchor", "downbeat.anchor_seconds": 0.75, "tempo.mode": "fixed", "tempo.bpm": 120.0, "tempo.grid_source": "regular_grid"})
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual(result["downbeats"], [{"event_id": "downbeat.000001", "time_seconds": 0.75, "source_refs": ["interpretation:downbeat.anchor_seconds", "interpretation:downbeat.mode"]}])
        self.assertEqual(result["beats"][0]["time_seconds"], 0.25)

    def test_neutral_sections_preserve_signal_provenance_and_order(self) -> None:
        result = resolver.resolve_music_map(_fixture(), None)
        self.assertEqual([row["label_kind"] for row in result["sections"]], ["neutral", "neutral"])
        self.assertEqual(result["sections"][0]["source_refs"], ["evidence:section.1efa580dba13898815c36db5bad9b50d372c91eeb4b7c52c5f58319480ef4131"])
        self.assertLessEqual(result["sections"][0]["end_seconds"], result["sections"][1]["start_seconds"])

    def test_artist_section_override_does_not_require_lock_field(self) -> None:
        evidence = _fixture()
        body = _body()
        body["sections"] = [_section_body("artist-a", 0.0, 5.0, "A"), _section_body("artist-b", 5.0, 12.0, "B")]
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))
        self.assertEqual([(row["start_seconds"], row["end_seconds"]) for row in result["sections"]], [(0.0, 5.0), (5.0, 12.0)])
        self.assertTrue(all(ref.startswith("interpretation:section.") for ref in result["sections"][0]["source_refs"]))

    def test_semantic_label_has_artist_or_catalog_provenance(self) -> None:
        evidence = _catalog_evidence()
        result = resolver.resolve_music_map(evidence, None)
        semantic = [row for row in result["sections"] if row["label_kind"] == "semantic"]
        self.assertEqual([row["label"] for row in semantic], ["Intro", "Chorus"])
        self.assertTrue(all(ref.startswith("catalog:") for row in semantic for ref in row["source_refs"]))

    def test_missing_evidence_families_resolve_to_unavailable_or_empty(self) -> None:
        evidence = _fixture()
        for family in ("tempo", "beats", "meter", "downbeats", "sections", "accents", "energy"):
            with self.subTest(family=family):
                changed = copy.deepcopy(evidence)
                if family == "tempo":
                    changed["families"][family]["status"] = "unavailable"
                    changed["families"][family]["candidates"] = []
                elif family == "meter":
                    changed["families"][family]["status"] = "unavailable"
                    changed["families"][family]["candidates"] = []
                    changed["families"][family]["legacy_selected"] = {"beats_per_bar": None, "status": "none", "assumed": False, "source": "signal", "confidence": None}
                elif family == "energy":
                    changed["families"][family]["status"] = "unavailable"
                    changed["families"][family]["samples"] = []
                else:
                    changed["families"][family]["status"] = "unavailable"
                    changed["families"][family]["events" if family in {"beats", "downbeats", "accents"} else "candidates"] = []
                changed["evidence_id"] = contracts.compute_evidence_id(changed)
                changed = contracts.validate_evidence(changed)
                result = resolver.resolve_music_map(changed, None)
                if family == "tempo":
                    self.assertEqual(result["tempo"]["status"], "unavailable")
                elif family == "meter":
                    self.assertEqual(result["meter"]["status"], "unavailable")
                elif family == "energy":
                    self.assertEqual(result["energy"]["samples"], [])
                else:
                    key = "downbeats" if family == "downbeats" else family
                    self.assertEqual(result[key], [])

    def test_warning_code_ref_validity_matches_frozen_exact_refs(self) -> None:
        evidence = _fixture()
        body = _body(**{"tempo.selected_candidate_id": "tempo." + "b" * 64, "tempo.grid_source": "regular_grid"})
        changed = copy.deepcopy(evidence)
        changed["families"]["downbeats"]["status"] = "unavailable"
        changed["families"]["downbeats"]["events"] = []
        changed["evidence_id"] = contracts.compute_evidence_id(changed)
        changed = contracts.validate_evidence(changed)
        result = resolver.resolve_music_map(changed, _persisted(changed, body))
        exact = {
            "selected_candidate_missing": ["interpretation:tempo.selected_candidate_id"],
            "regular_grid_anchor_missing": ["interpretation:tempo.grid_source"],
            "bar_math_withheld": ["map:meter", "map:tempo"],
            "legacy_evidence_loss": ["evidence:migration.loss_flags"],
            "catalog_snapshot_absent": ["catalog:catalog_snapshot_hash"],
        }
        for warning in result["warnings"]:
            self.assertEqual(warning["source_refs"], exact[warning["code"]])

    def test_warnings_sorted_by_fixed_code_enum_then_serialized_refs(self) -> None:
        evidence = _fixture()
        body = _body(**{"tempo.selected_candidate_id": "tempo." + "b" * 64, "tempo.grid_source": "regular_grid"})
        changed = copy.deepcopy(evidence)
        changed["families"]["downbeats"]["status"] = "unavailable"
        changed["families"]["downbeats"]["events"] = []
        changed["evidence_id"] = contracts.compute_evidence_id(changed)
        changed = contracts.validate_evidence(changed)
        result = resolver.resolve_music_map(changed, _persisted(changed, body))
        order = {code: index for index, code in enumerate(("selected_candidate_missing", "regular_grid_anchor_missing", "bar_math_withheld", "legacy_evidence_loss", "catalog_snapshot_absent"))}
        self.assertEqual(result["warnings"], sorted(result["warnings"], key=lambda row: (order[row["code"]], json.dumps(row["source_refs"], separators=(",", ":")))))
        self.assertEqual(len({(row["code"], tuple(row["source_refs"])) for row in result["warnings"]}), len(result["warnings"]))

    def test_timestamp_independence_keeps_map_bytes_and_id_unchanged(self) -> None:
        evidence = _fixture()
        first = resolver.resolve_music_map(evidence, _persisted(evidence, _body(), updated_at="2026-08-28T00:00:00Z"))
        second = resolver.resolve_music_map(evidence, _persisted(evidence, _body(), updated_at="2026-08-29T00:00:00Z"))
        self.assertEqual(contracts.canonical_json_bytes(first), contracts.canonical_json_bytes(second))
        self.assertEqual(first["map_id"], second["map_id"])

    def test_deterministic_content_bound_map_id_matches_contract_and_repeated_bytes(self) -> None:
        evidence = _fixture()
        interpretation = _persisted(evidence, _body())
        first = resolver.resolve_music_map(evidence, interpretation)
        second = resolver.resolve_music_map(copy.deepcopy(evidence), copy.deepcopy(interpretation))
        self.assertEqual(first, second)
        self.assertEqual(contracts.canonical_json_bytes(first), contracts.canonical_json_bytes(second))
        self.assertEqual(first["map_id"], contracts.compute_map_id(first))

    def test_no_forbidden_application_or_provider_fields_are_exposed(self) -> None:
        result = resolver.resolve_music_map(_fixture(), None)
        forbidden = {"cut_decisions", "keyframes", "model_blocks", "overlap", "provider", "application", "cut_worthiness", "source_path", "updated_at", "mtimes"}
        self.assertTrue(forbidden.isdisjoint(result))
        serialized = contracts.canonical_json_bytes(result).decode("utf-8")
        for field in forbidden:
            self.assertNotIn(f'"{field}"', serialized)

    def test_fixed_4_4_starts_at_exact_near_matched_beat_and_uses_rational_pulse_grouping(self) -> None:
        evidence = _fixture()
        authored_anchor = 0.5108004
        body = _body(**{
            "tempo.mode": "inherit",
            "tempo.beat_unit": "eighth",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": authored_anchor,
        })

        interpretation = _persisted(evidence, body)
        body_bytes = contracts.canonical_json_bytes(body)
        interpretation_bytes = contracts.canonical_json_bytes(interpretation)
        result = resolver.resolve_music_map(evidence, interpretation)
        self.assertEqual(contracts.canonical_json_bytes(body), body_bytes)
        self.assertEqual(contracts.canonical_json_bytes(interpretation), interpretation_bytes)
        self.assertEqual(
            contracts.canonical_json_bytes(interpretation["downbeat"]["anchor_seconds"]),
            contracts.canonical_json_bytes(body["downbeat"]["anchor_seconds"]),
        )
        effective_times = [row["time_seconds"] for row in result["beats"]]
        matches = [time for time in effective_times if abs(time - authored_anchor) <= 1e-6]

        self.assertEqual(matches, [0.5108])
        self.assertNotEqual(authored_anchor, matches[0])
        self.assertEqual(
            [row["start_seconds"] for row in result["bars"]],
            [0.5108, 4.5279, 8.5217],
        )
        self.assertEqual(result["bars"][0]["start_seconds"], matches[0])
        self.assertTrue(all(row["number"] > 0 for row in result["bars"]))
        self.assertEqual([row["number"] for row in result["bars"]], [1, 2, 3])
        self.assertFalse(any(row["start_seconds"] < matches[0] for row in result["bars"]))
        self.assertEqual(result["bars"][-1]["end_seconds"], result["duration_seconds"])
        self.assertEqual(
            result["bars"][0]["source_refs"],
            ["map:downbeat.000001", "map:meter", "map:tempo"],
        )

    def test_public_resolve_includes_unique_decimal_phase_match_at_exact_tolerance(self) -> None:
        evidence = copy.deepcopy(_fixture())
        detected_time = 0.0000001
        authored_phase = 0.0000011
        evidence["families"]["beats"]["events"][0]["time_seconds"] = detected_time
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        decimal_context = Context(prec=50, rounding=ROUND_HALF_EVEN)
        with localcontext(decimal_context):
            self.assertEqual(
                Decimal(contracts.canonical_json_bytes(authored_phase).decode("ascii"))
                - Decimal(contracts.canonical_json_bytes(detected_time).decode("ascii")),
                Decimal("0.000001"),
            )
        body = _body(**{
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": authored_phase,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["beats"][0]["time_seconds"], detected_time)
        self.assertEqual(result["bars"][0]["bar_id"], "bar.000001")
        self.assertEqual(result["bars"][0]["number"], 1)
        self.assertEqual(result["bars"][0]["start_seconds"], detected_time)

    def test_public_resolve_preserves_integer_detected_beat_and_bar_end_types(self) -> None:
        payload = json.loads((FIXTURE_DIR / "minimal-signal.json").read_text(encoding="utf-8"))
        payload["duration"] = 4
        for field in ("tempo_curve", "tempo_curve_raw", "accents", "energy"):
            payload[field] = [row for row in payload[field] if row["time"] <= 4]
        payload["beats"] = [0, 1, 2, 3, 4]
        payload["downbeats"] = [0]
        payload["sections"] = []
        evidence = import_v6_module.import_v6(payload)[0]
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 60,
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertIs(type(result["beats"][4]["time_seconds"]), int)
        self.assertEqual(result["beats"][4]["time_seconds"], 4)
        self.assertIs(type(result["bars"][0]["end_seconds"]), int)
        self.assertEqual(result["bars"][0]["end_seconds"], 4)
        self.assertEqual(contracts.canonical_json_bytes(result["bars"][0]["end_seconds"]), b"4")

        mixed_body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 60,
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        mixed_body["meter"]["regions"] = [{
            "region_id": "integer-boundary",
            "start_seconds": 0,
            "end_seconds": 2,
            "numerator": 4,
            "denominator": 4,
            "confirmed_by_artist": True,
        }]
        mixed_result = resolver.resolve_music_map(evidence, _persisted(evidence, mixed_body))

        self.assertIs(type(mixed_result["bars"][0]["end_seconds"]), int)
        self.assertEqual(mixed_result["bars"][0]["end_seconds"], 2)
        self.assertEqual(contracts.canonical_json_bytes(mixed_result["bars"][0]["end_seconds"]), b"2")

    def test_public_resolve_uses_raw_duration_representation_when_final_beat_is_equal_float(self) -> None:
        evidence = _explicit_detected_evidence(4, [0, 1, 2, 3, 4.0], [0])
        self.assertIs(type(evidence["analyzer"]["decoded_audio"]["duration_seconds"]), int)
        self.assertIs(type(evidence["families"]["beats"]["events"][-1]["time_seconds"]), float)

        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 60,
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "inherit",
        })
        authored_before = copy.deepcopy(body)
        authored_bytes_before = contracts.canonical_json_bytes(body)

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["meter"]["status"], "fixed")
        self.assertEqual(result["tempo"]["grid_source"], "detected_beats")
        self.assertEqual(result["downbeats"][0]["time_seconds"], 0)
        self.assertEqual(result["bars"][0]["end_seconds"], 4)
        self.assertIs(type(result["bars"][0]["end_seconds"]), int)
        timing_bytes = contracts.canonical_json_bytes(contracts.music_timing_projection(result))
        self.assertIn(b'"end_seconds":4,', timing_bytes)
        self.assertNotIn(b'"end_seconds":4.0,', timing_bytes)
        self.assertEqual(body, authored_before)
        self.assertEqual(contracts.canonical_json_bytes(body), authored_bytes_before)

    def test_historical_zero_phase_match_withholds_bars_without_bar_identity(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.25,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["bars"], [])
        self.assertFalse(any("bar_id" in row or "number" in row for row in result["bars"]))
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )

    def test_historical_multiple_phase_match_withholds_bars_without_bar_identity(self) -> None:
        evidence = copy.deepcopy(_fixture())
        evidence["families"]["beats"]["events"][0]["time_seconds"] = 0.0
        evidence["families"]["beats"]["events"][1]["time_seconds"] = 0.0000004
        evidence["evidence_id"] = contracts.compute_evidence_id(evidence)
        evidence = contracts.validate_evidence(evidence)
        body = _body(**{
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.0000002,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["bars"], [])
        self.assertFalse(any("bar_id" in row or "number" in row for row in result["bars"]))
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )

    def test_mixed_regions_reset_grouping_without_mutating_beats_or_gap_ordinals(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        body["meter"]["regions"] = [
            {
                "region_id": "anchor",
                "start_seconds": 0.0,
                "end_seconds": 3.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "later",
                "start_seconds": 4.0171,
                "end_seconds": 9.0,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
        ]

        expected_beats = resolver.resolve_music_map(evidence, None)["beats"]
        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["beats"], expected_beats)
        self.assertEqual(
            [(row["start_seconds"], row["end_seconds"], row["meter_region_id"]) for row in result["bars"]],
            [
                (0.5108, 2.0201, "anchor"),
                (2.0201, 3.0, "anchor"),
                (4.0171, 6.014, "later"),
                (6.014, 8.0109, "later"),
                (8.0109, 9.0, "later"),
            ],
        )
        self.assertEqual([row["bar_id"] for row in result["bars"]], [f"bar.{index:06d}" for index in range(1, 6)])
        self.assertEqual([row["number"] for row in result["bars"]], [1, 2, 3, 4, 5])
        self.assertFalse(any(3.0 <= row["start_seconds"] < 4.0171 for row in result["bars"]))
        self.assertEqual(
            result["bars"][0]["source_refs"],
            ["interpretation:meter.region.anchor", "map:downbeat.000001", "map:meter", "map:tempo"],
        )
        self.assertTrue(all(
            row["source_refs"] == ["interpretation:meter.region.anchor", "map:downbeat.000001", "map:meter", "map:tempo"]
            for row in result["bars"][:2]
        ))
        self.assertTrue(all(
            row["source_refs"] == ["interpretation:meter.region.later", "map:meter", "map:tempo"]
            for row in result["bars"][2:]
        ))

    def test_regular_grid_mixed_region_reuses_global_pulse_for_near_boundary(self) -> None:
        evidence = _fixture()
        common = {
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "quarter",
            "tempo.grid_source": "regular_grid",
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5108,
        }
        regular_body = _body(**{**common, "meter.mode": "inherit"})
        expected_beats = resolver.resolve_music_map(evidence, _persisted(evidence, regular_body))["beats"]

        body = _body(**{
            **common,
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
        })
        body["meter"]["regions"] = [
            {
                "region_id": "anchor",
                "start_seconds": 0.0,
                "end_seconds": 3.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "later",
                "start_seconds": 4.0108008,
                "end_seconds": 9.0,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
        ]

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["beats"], expected_beats)
        self.assertEqual(result["bars"][2]["meter_region_id"], "later")
        self.assertEqual(result["bars"][2]["start_seconds"], 4.0108)
        self.assertNotEqual(result["bars"][2]["start_seconds"], 4.0108008)
        self.assertEqual(
            [row["start_seconds"] for row in result["bars"]],
            [0.5108, 2.0108, 4.0108, 6.0108, 8.0108],
        )

    def test_historical_fixed_incompatible_rational_withholds_bars_once_without_fabrication(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.mode": "fixed",
            "tempo.bpm": 120.0,
            "tempo.beat_unit": "dotted_quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "fixed",
            "meter.numerator": 4,
            "meter.denominator": 4,
            "downbeat.mode": "anchor",
            "downbeat.anchor_seconds": 0.5108,
        })

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(result["bars"], [])
        self.assertEqual([row["bar_id"] for row in result["bars"]], [])
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )
        self.assertEqual(result["meter"]["numerator"], 4)
        self.assertEqual(result["meter"]["denominator"], 4)

    def test_mixed_two_invalid_regions_withholds_both_before_later_valid_region(self) -> None:
        evidence = _fixture()
        body = _body(**{
            "tempo.beat_unit": "dotted_quarter",
            "tempo.grid_source": "detected_beats",
            "meter.mode": "mixed",
            "meter.confirmed_by_artist": True,
            "downbeat.mode": "inherit",
        })
        body["meter"]["regions"] = [
            {
                "region_id": "anchor",
                "start_seconds": 0.0,
                "end_seconds": 3.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "invalid",
                "start_seconds": 4.0171,
                "end_seconds": 6.5,
                "numerator": 4,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "unmatched",
                "start_seconds": 6.6,
                "end_seconds": 7.0,
                "numerator": 3,
                "denominator": 4,
                "confirmed_by_artist": True,
            },
            {
                "region_id": "later",
                "start_seconds": 7.0124,
                "end_seconds": 11.0,
                "numerator": 6,
                "denominator": 8,
                "confirmed_by_artist": True,
            },
        ]

        result = resolver.resolve_music_map(evidence, _persisted(evidence, body))

        self.assertEqual(
            [(row["start_seconds"], row["end_seconds"], row["meter_region_id"]) for row in result["bars"]],
            [
                (0.5108, 1.5093, "anchor"),
                (1.5093, 2.531, "anchor"),
                (2.531, 3.0, "anchor"),
                (7.0124, 8.0109, "later"),
                (8.0109, 9.0093, "later"),
                (9.0093, 10.031, "later"),
                (10.031, 11.0, "later"),
            ],
        )
        self.assertEqual([row["bar_id"] for row in result["bars"]], [f"bar.{index:06d}" for index in range(1, 8)])
        self.assertEqual([row["number"] for row in result["bars"]], list(range(1, 8)))
        self.assertNotIn("invalid", {row["meter_region_id"] for row in result["bars"]})
        self.assertNotIn("unmatched", {row["meter_region_id"] for row in result["bars"]})
        self.assertEqual(
            [row for row in result["warnings"] if row["code"] == "bar_math_withheld"],
            [{"code": "bar_math_withheld", "source_refs": ["map:meter", "map:tempo"]}],
        )
        self.assertTrue(all(
            row["source_refs"] == ["interpretation:meter.region.anchor", "map:downbeat.000001", "map:meter", "map:tempo"]
            for row in result["bars"][:3]
        ))
        self.assertTrue(all(
            row["source_refs"] == ["interpretation:meter.region.later", "map:meter", "map:tempo"]
            for row in result["bars"][3:]
        ))


if __name__ == "__main__":
    unittest.main()
