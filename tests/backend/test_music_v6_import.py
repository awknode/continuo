from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
FIXTURE_DIR = ROOT / "tests" / "fixtures" / "music-v6"
MUSIC_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "music_core"
PACKAGE_NAME = "film_suite_music_core_import_tests"


def _load_importer():
    for name in list(sys.modules):
        if name == PACKAGE_NAME or name.startswith(f"{PACKAGE_NAME}."):
            sys.modules.pop(name, None)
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
    module_name = f"{PACKAGE_NAME}.import_v6"
    module_spec = importlib.util.spec_from_file_location(module_name, MUSIC_CORE_DIR / "import_v6.py")
    if module_spec is None or module_spec.loader is None:
        raise ImportError(f"cannot load importer from {MUSIC_CORE_DIR}")
    module = importlib.util.module_from_spec(module_spec)
    sys.modules[module_name] = module
    module_spec.loader.exec_module(module)
    return module


IMPORTER = _load_importer()
MusicContractError = IMPORTER.MusicContractError
import_v6 = IMPORTER.import_v6


def _fixture(name: str = "minimal-signal.json") -> dict:
    return json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))


def _sha(value: object) -> str:
    return hashlib.sha256(IMPORTER.canonical_json_bytes(value)).hexdigest()


def _catalog_row(*, artist_validated: bool = False) -> dict:
    row = {
        "id": "scrubbed-recording",
        "title": "<scrubbed>",
        "tempo": {
            "status": "fixed",
            "bpm": 120.0,
            "candidates": [{"bpm": 120.0, "relation": "primary"}],
        },
        "meter": {"status": "fixed", "value": 4},
    }
    if artist_validated:
        row["structure"] = {
            "status": "artist_validated",
            "sections": [
                {"start": 0.0, "label": "A"},
                {"start": 6.0, "label": "B"},
            ],
        }
    return row


def _catalog_document(sha256: str, *, include_matching: bool = True, artist_validated: bool = False) -> dict:
    recordings = {
        (sha256 if include_matching else "f" * 64): _catalog_row(artist_validated=artist_validated),
    }
    return {
        "schema": "flux3.known-recordings/1",
        "description": "<scrubbed catalog>",
        "recordings": recordings,
    }


def _catalog_entry(sha256: str) -> dict:
    return {sha256: _catalog_row()}


class MusicV6ImportTests(unittest.TestCase):
    def assertInvalid(self, value, *, catalog_record=None) -> None:
        with self.assertRaises(MusicContractError):
            import_v6(value, catalog_record=catalog_record)

    def test_minimal_signal_import_returns_valid_evidence_waveform_and_audit(self) -> None:
        evidence, waveform, audit = import_v6(_fixture())
        self.assertEqual(evidence["schema"], "studio.music-evidence/1")
        self.assertEqual(waveform["schema"], "studio.music-waveform/1")
        self.assertTrue(audit["ok"])
        self.assertEqual(evidence["track_sha256"], _fixture()["source_sha256"])
        self.assertEqual(waveform["track_sha256"], evidence["track_sha256"])

    def test_complete_v6_field_census_is_accepted(self) -> None:
        payload = _fixture()
        self.assertEqual(len(payload), 24)
        evidence, waveform, audit = import_v6(payload)
        self.assertEqual(audit["top_level_keys"], sorted(payload))
        self.assertEqual(audit["top_level_key_count"], 24)
        self.assertEqual(waveform["bucket_count"], len(payload["peaks"]))
        self.assertEqual(evidence["migration"]["source_schema"], "flux3.music/6")

    def test_tempo_curve_status_and_legacy_normalized_curve_source_are_preserved(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        tempo = evidence["families"]["tempo"]
        self.assertEqual(tempo["legacy_curve_status"], "normalized")
        self.assertEqual(tempo["legacy_normalized_curve_source"], "legacy_hybrid")
        self.assertEqual(tempo["legacy_normalized_curve"][0], {"time_seconds": 0.0, "bpm": 117.45})

    def test_signal_tempo_candidates_and_selected_fields_are_split(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        tempo = evidence["families"]["tempo"]
        self.assertEqual(len(tempo["candidates"]), 1)
        self.assertEqual(tempo["candidates"][0]["source"], "signal")
        self.assertEqual(tempo["candidates"][0]["selected_for_grid"], True)
        self.assertEqual(tempo["legacy_selected"], {"bpm": 119.92, "status": "fixed", "source": "signal", "confidence": 0.714})

    def test_all_nullable_tempo_diagnostics_are_preserved(self) -> None:
        payload = _fixture()
        payload["tempo_global"].update({
            "triplet_bpm": None,
            "octave_margin": None,
            "octave_ambiguous": None,
            "alt_bpm": None,
        })
        evidence, _, _ = import_v6(payload)
        self.assertEqual(evidence["families"]["tempo"]["legacy_diagnostics"], {
            "triplet_bpm": None,
            "octave_margin": None,
            "octave_ambiguous": None,
            "alt_bpm": None,
        })

    def test_selected_tempo_source_value_status_and_confidence_are_preserved(self) -> None:
        payload = _fixture()
        payload["tempo_global"].update({"bpm": 138.0, "status": "ambiguous", "source": "recording_catalog", "confidence": 0.8})
        evidence, _, _ = import_v6(payload)
        self.assertEqual(evidence["families"]["tempo"]["legacy_selected"], {
            "bpm": 138.0, "status": "ambiguous", "source": "recording_catalog", "confidence": 0.8,
        })
        self.assertIn("legacy_selected_claims_mixed", evidence["migration"]["loss_flags"])

    def test_meter_preserves_beats_per_bar_and_legacy_selected_without_denominator(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        meter = evidence["families"]["meter"]
        self.assertEqual(meter["legacy_selected"]["beats_per_bar"], 2)
        self.assertNotIn("numerator", meter["legacy_selected"])
        self.assertNotIn("denominator", meter["legacy_selected"])
        self.assertEqual(meter["candidates"][0]["beats_per_bar"], 2)

    def test_catalog_selected_tempo_is_retained_as_legacy_hybrid(self) -> None:
        payload = _fixture()
        payload["tempo_global"]["source"] = "recording_catalog"
        payload["tempo_global"]["candidates"] = [{
            "bpm": 138.0, "relation": "primary", "source": "recording_catalog",
            "confidence": 0.9, "selected_for_grid": True,
        }]
        evidence, _, _ = import_v6(payload)
        row = evidence["families"]["tempo"]["candidates"][0]
        self.assertEqual(row["source"], "legacy_hybrid")
        self.assertEqual(row["relation"], "primary")

    def test_catalog_selected_meter_is_retained_as_legacy_hybrid(self) -> None:
        payload = _fixture()
        payload["meter"]["source"] = "recording_catalog"
        payload["meter"]["candidates"] = [{"value": 4, "label": "catalogued"}]
        evidence, _, _ = import_v6(payload)
        row = evidence["families"]["meter"]["candidates"][0]
        self.assertEqual(row["source"], "legacy_hybrid")
        self.assertEqual(row["beats_per_bar"], 4)

    def test_downbeat_family_confidence_and_hybrid_dependency_are_preserved(self) -> None:
        payload = _fixture()
        payload["meter"]["source"] = "recording_catalog"
        evidence, _, _ = import_v6(payload)
        downbeats = evidence["families"]["downbeats"]
        self.assertEqual(downbeats["family_confidence"], 0.5)
        self.assertEqual(downbeats["dependencies"], ["beats", "catalog_facts:meter"])
        self.assertTrue(all(row["source"] == "legacy_hybrid" for row in downbeats["events"]))

    def test_catalog_sections_are_unavailable_and_loss_is_explicit(self) -> None:
        evidence, _, _ = import_v6(_fixture("catalog-overridden.json"))
        self.assertEqual(evidence["families"]["sections"], {"status": "unavailable", "candidates": []})
        self.assertIn("raw_signal_sections_lost_by_v6_override", evidence["migration"]["loss_flags"])
        self.assertIn("legacy_selected_claims_mixed", evidence["migration"]["loss_flags"])

    def test_v6_identified_recording_never_becomes_catalog_facts(self) -> None:
        payload = _fixture("catalog-overridden.json")
        evidence, _, audit = import_v6(payload)
        facts = evidence["families"]["catalog_facts"]
        self.assertIsNone(facts["match"])
        self.assertIsNone(facts["recording_id"])
        self.assertEqual(evidence["migration"]["legacy_identified_recording"], payload["identified_recording"])
        self.assertIn("catalog_details_absent_from_v6", evidence["migration"]["loss_flags"])
        self.assertTrue(audit["catalog_snapshot_absent"])

    def test_absent_catalog_uses_fixed_empty_projection_snapshot_hash(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        facts = evidence["families"]["catalog_facts"]
        projection = dict(facts)
        expected_hash = _sha({key: projection[key] for key in projection if key != "catalog_snapshot_hash"})
        self.assertEqual(facts["catalog_snapshot_hash"], expected_hash)
        self.assertEqual(facts["catalog_snapshot_hash"], import_v6(_fixture())[0]["families"]["catalog_facts"]["catalog_snapshot_hash"])

    def test_exact_sha_catalog_enriches_snapshot_and_hash(self) -> None:
        payload = _fixture()
        catalog = _catalog_document(payload["source_sha256"])
        evidence, _, _ = import_v6(payload, catalog_record=catalog)
        facts = evidence["families"]["catalog_facts"]
        self.assertEqual(facts["match"], "sha256")
        self.assertEqual(facts["recording_id"], "scrubbed-recording")
        self.assertEqual(facts["title"], "<scrubbed>")
        self.assertEqual(facts["tempo"]["bpm"], 120.0)
        self.assertEqual(facts["meter"]["value"], 4)
        self.assertIn("catalog_snapshot_not_bound_to_v6_analysis", evidence["migration"]["loss_flags"])
        self.assertNotIn("catalog_details_absent_from_v6", evidence["migration"]["loss_flags"])
        self.assertEqual(facts["catalog_snapshot_hash"], _sha({key: facts[key] for key in facts if key != "catalog_snapshot_hash"}))

    def test_valid_catalog_with_absent_row_does_not_create_catalog_facts(self) -> None:
        payload = _fixture()
        evidence, _, _ = import_v6(payload, catalog_record=_catalog_document(payload["source_sha256"], include_matching=False))
        self.assertIsNone(evidence["families"]["catalog_facts"]["match"])
        self.assertNotIn("catalog_snapshot_not_bound_to_v6_analysis", evidence["migration"]["loss_flags"])

    def test_exact_sha_single_entry_catalog_is_accepted(self) -> None:
        payload = _fixture()
        evidence, _, _ = import_v6(payload, catalog_record=_catalog_entry(payload["source_sha256"]))
        self.assertEqual(evidence["families"]["catalog_facts"]["match"], "sha256")

    def test_wrong_sha_or_unknown_catalog_key_is_rejected(self) -> None:
        payload = _fixture()
        self.assertInvalid(payload, catalog_record={"f" * 64: _catalog_row()})
        self.assertInvalid(payload, catalog_record={"unknown": _catalog_row()})

    def test_missing_malformed_future_and_oversize_catalogs_fail_closed(self) -> None:
        payload = _fixture()
        cases = [
            None,
            {},
            {"schema": "flux3.known-recordings/2", "description": "x", "recordings": {}},
            {"schema": "flux3.known-recordings/1", "description": "x", "recordings": {"bad": _catalog_row()}},
            {"schema": "flux3.known-recordings/1", "description": "x" * 5000, "recordings": {}},
        ]
        for catalog in cases[1:]:
            with self.subTest(catalog=catalog.get("schema", "malformed")):
                self.assertInvalid(payload, catalog_record=catalog)

    def test_invalid_sibling_catalog_row_fails_strict_load(self) -> None:
        payload = _fixture()
        catalog = _catalog_document(payload["source_sha256"])
        catalog["recordings"]["1" * 64] = {"id": "bad"}
        self.assertInvalid(payload, catalog_record=catalog)

    def test_artist_validated_catalog_structure_remains_catalog_provenance(self) -> None:
        payload = _fixture()
        evidence, _, _ = import_v6(payload, catalog_record=_catalog_document(payload["source_sha256"], artist_validated=True))
        structure = evidence["families"]["catalog_facts"]["structure"]
        self.assertEqual(structure, {
            "status": "artist_validated",
            "sections": [
                {"start": 0.0, "label": "A"},
                {"start": 6.0, "label": "B"},
            ],
        })
        self.assertEqual(evidence["families"]["sections"]["status"], "available")

    def test_legacy_normalized_curve_is_not_substituted_for_raw_signal_curve(self) -> None:
        payload = _fixture()
        payload["tempo_curve"] = [{"time": 0.0, "bpm": 130.0}]
        evidence, _, _ = import_v6(payload)
        self.assertEqual(evidence["families"]["tempo"]["raw_curve"][0]["bpm"], 117.45)
        self.assertEqual(evidence["families"]["tempo"]["legacy_normalized_curve"][0]["bpm"], 130.0)

    def test_hybrid_downbeats_record_the_catalog_meter_dependency(self) -> None:
        payload = _fixture()
        payload["meter"]["source"] = "recording_catalog"
        evidence, _, _ = import_v6(payload)
        self.assertEqual(evidence["families"]["downbeats"]["dependencies"], ["beats", "catalog_facts:meter"])

    def test_waveform_count_mismatch_is_rejected_and_exact_rate_equations_are_used(self) -> None:
        payload = _fixture()
        payload["peaks"] = payload["peaks"] + [[0.0, 0.0, 0.0]]
        self.assertInvalid(payload)
        evidence, waveform, _ = import_v6(_fixture())
        self.assertEqual(waveform["bucket_count"], len(_fixture()["peaks"]))
        self.assertEqual(waveform["estimated_effective_bucket_rate_hz"], round(len(_fixture()["peaks"]) / 12.0, 6))
        self.assertEqual(waveform["estimated_bucket_span_seconds"], round(12.0 / len(_fixture()["peaks"],), 6))
        self.assertEqual(evidence["waveform"]["bucket_count"], waveform["bucket_count"])

    def test_energy_hop_and_effective_rate_follow_exact_equations(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        energy = evidence["families"]["energy"]
        self.assertEqual(energy["requested_sample_rate_hz"], 20)
        self.assertEqual(energy["hop_samples"], round(22050 / 20))
        self.assertEqual(energy["estimated_effective_sample_rate_hz"], round(22050 / energy["hop_samples"], 6))

    def test_source_path_is_removed_from_artifacts_and_only_presence_is_audited(self) -> None:
        payload = _fixture()
        source_path = payload["source_path"]
        evidence, waveform, audit = import_v6(payload)
        rendered = json.dumps((evidence, waveform, audit), sort_keys=True)
        self.assertNotIn(source_path, rendered)
        self.assertNotIn("source_path", evidence)
        self.assertNotIn("source_path", waveform)
        self.assertTrue(audit["source_path_present"])

    def test_timestamp_raw_hash_and_excluded_application_data_are_audit_only(self) -> None:
        payload = _fixture()
        raw_hash = _sha(payload)
        evidence, waveform, audit = import_v6(payload)
        self.assertEqual(audit["raw_payload_sha256"], raw_hash)
        self.assertEqual(audit["analyzed_at"], payload["analyzed_at"])
        self.assertNotIn("analyzed_at", evidence)
        self.assertNotIn("analyzed_at", waveform)
        self.assertNotIn("integer_spans", json.dumps(evidence, sort_keys=True))
        self.assertNotIn("integer_spans", json.dumps(waveform, sort_keys=True))

    def test_exhaustive_loss_flags_are_sorted_unique_and_independently_evaluated(self) -> None:
        payload = _fixture("catalog-overridden.json")
        evidence, _, _ = import_v6(payload)
        flags = evidence["migration"]["loss_flags"]
        expected = {
            "source_path_removed", "analyzed_at_removed", "duration_rounded_to_milliseconds",
            "legacy_runtime_unrecorded", "legacy_stream_unpinned", "application_projection_removed",
            "raw_signal_sections_lost_by_v6_override", "catalog_details_absent_from_v6",
            "legacy_selected_claims_mixed",
        }
        self.assertEqual(flags, sorted(expected))
        self.assertEqual(flags, sorted(set(flags)))

    def test_duration_rounding_flag_is_always_present(self) -> None:
        payload = _fixture()
        payload["duration"] = 12.345
        evidence, _, _ = import_v6(payload)
        self.assertIn("duration_rounded_to_milliseconds", evidence["migration"]["loss_flags"])

    def test_legacy_default_stream_is_explicitly_unpinned(self) -> None:
        evidence, _, _ = import_v6(_fixture())
        self.assertEqual(evidence["analyzer"]["decoded_audio"]["stream_selector"], "legacy_default_audio_stream")
        self.assertIn("legacy_stream_unpinned", evidence["migration"]["loss_flags"])
        self.assertNotIn("0:a:0", json.dumps(evidence, sort_keys=True))

    def test_evidence_and_waveform_ids_are_content_bound(self) -> None:
        evidence, waveform, _ = import_v6(_fixture())
        self.assertEqual(evidence["evidence_id"], IMPORTER.compute_evidence_id(evidence))
        self.assertEqual(waveform["waveform_id"], IMPORTER.compute_waveform_id(waveform))
        changed = copy.deepcopy(evidence)
        changed["migration"]["legacy_identified_recording"] = {"id": "scrubbed", "title": None, "match": None, "evidence": []}
        self.assertNotEqual(evidence["evidence_id"], IMPORTER.compute_evidence_id(changed))

    def test_malformed_or_future_v6_is_rejected_with_finite_contract_error(self) -> None:
        self.assertInvalid(_fixture("malformed-future.json"))
        payload = _fixture()
        payload["extra"] = True
        self.assertInvalid(payload)

    def test_import_does_not_mutate_input(self) -> None:
        payload = _fixture()
        before = copy.deepcopy(payload)
        import_v6(payload)
        self.assertEqual(payload, before)

    def test_import_does_not_open_embedded_source_or_import_librosa(self) -> None:
        payload = _fixture()
        # Order-independent: assert that the import_v6 CALL itself does not newly
        # import librosa. Another suite (the ported analyzer) legitimately imports
        # librosa and leaves it in sys.modules, so a global assertNotIn would be
        # order-dependent. Snapshot before, and only fail if the call adds it.
        librosa_present_before = "librosa" in sys.modules
        with patch("builtins.open", side_effect=AssertionError("importer opened a file")):
            evidence, waveform, _ = import_v6(payload)
        self.assertEqual(evidence["track_sha256"], payload["source_sha256"])
        self.assertEqual(waveform["bucket_count"], len(payload["peaks"]))
        if not librosa_present_before:
            self.assertNotIn(
                "librosa", sys.modules,
                "import_v6 must not import librosa",
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
