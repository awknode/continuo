import copy
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FIXTURE_DIR = ROOT / "tests" / "fixtures" / "music-v6"
AUDIT_PATH = ROOT / "scripts" / "audit-music-v6.py"
EXPECTED_KEYS = {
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


def load_audit_module():
    spec = importlib.util.spec_from_file_location("audit_music_v6", AUDIT_PATH)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load audit module from {AUDIT_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_fixture(name):
    with (FIXTURE_DIR / name).open("r", encoding="utf-8") as handle:
        return json.load(handle)


class MusicV6AuditTests(unittest.TestCase):
    def test_accepts_complete_v6_and_reports_exact_24_keys(self):
        audit = load_audit_module()
        result = audit.audit(load_fixture("minimal-signal.json"))
        self.assertTrue(result["ok"])
        self.assertEqual(result["top_level_keys"], sorted(EXPECTED_KEYS))
        self.assertEqual(result["top_level_key_count"], 24)
        self.assertTrue(result["top_level_keys_exact"])

    def test_reports_source_path_presence_without_value(self):
        audit = load_audit_module()
        payload = load_fixture("minimal-signal.json")
        source_path = payload["source_path"]
        result = audit.audit(payload)
        rendered = json.dumps(result, sort_keys=True)
        self.assertTrue(result["source_path_present"])
        self.assertNotIn(source_path, rendered)
        self.assertNotIn(source_path, result)

    def test_reports_integer_spans_as_application_specific(self):
        audit = load_audit_module()
        result = audit.audit(load_fixture("minimal-signal.json"))
        self.assertEqual(result["integer_spans"], {
            "excluded": True,
            "status": "application-specific",
        })

    def test_detects_catalog_overridden_sections_as_lossy(self):
        audit = load_audit_module()
        result = audit.audit(load_fixture("catalog-overridden.json"))
        self.assertTrue(result["catalog_overridden"])
        self.assertTrue(result["raw_signal_sections_lost_by_v6_override"])

    def test_reports_duration_rounding_and_legacy_default_stream(self):
        audit = load_audit_module()
        result = audit.audit(load_fixture("minimal-signal.json"))
        self.assertTrue(result["duration_rounding"]["at_most_3_decimals"])
        self.assertEqual(result["legacy_default_audio_stream"], {
            "pinned_stream": False,
            "selected": True,
        })

    def test_rejects_malformed_or_future_schema_with_finite_code(self):
        audit = load_audit_module()
        result = audit.audit(load_fixture("malformed-future.json"))
        self.assertFalse(result["ok"])
        self.assertEqual(result["reason_code"], "invalid_music_evidence")
        self.assertIsInstance(result["message"], str)
        self.assertNotEqual(result["message"].strip(), "")
        self.assertNotIn("Traceback", json.dumps(result, sort_keys=True))

    def test_audit_does_not_write_or_change_cache_directory(self):
        audit = load_audit_module()
        with tempfile.TemporaryDirectory() as temp_dir:
            cache_dir = Path(temp_dir)
            (cache_dir / "existing.cache").write_text("stable", encoding="utf-8")
            before = audit.cache_directory_snapshot(cache_dir)
            result = audit.audit(copy.deepcopy(load_fixture("minimal-signal.json")))
            after = audit.cache_directory_snapshot(cache_dir)
        self.assertTrue(result["ok"])
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
