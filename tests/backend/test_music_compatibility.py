from __future__ import annotations

import asyncio
import copy
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


_ROOT = Path(__file__).resolve().parents[2]
_FIXTURE = _ROOT / "tests" / "fixtures" / "music-v6" / "minimal-signal.json"
_SHA = "a" * 64


class MusicCompatibilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.analysis = cls.api._load_music_analysis()
        tools_path = _ROOT / "backend" / "film-suite" / "__init__.py"
        tools_spec = importlib.util.spec_from_file_location(
            "film_suite_legacy_compatibility_tools", tools_path
        )
        if tools_spec is None or tools_spec.loader is None:
            raise ImportError(f"cannot load legacy tools from {tools_path}")
        cls.tools = importlib.util.module_from_spec(tools_spec)
        tools_spec.loader.exec_module(cls.tools)

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.home = self.root / "hermes-home"
        self.home.mkdir()
        self.localappdata = self.root / "localappdata"
        self.home_patch = mock.patch.object(self.api, "_active_hermes_home", return_value=self.home)
        self.home_patch.start()
        self.addCleanup(self.home_patch.stop)

    def _fixture(self, *, source: Path | None = None, track_sha256: str = _SHA) -> dict:
        payload = json.loads(_FIXTURE.read_text(encoding="utf-8"))
        payload["source_sha256"] = track_sha256
        if source is not None:
            payload["source_path"] = str(source)
        return payload

    def _legacy_response(self, payload: dict | None = None) -> tuple[dict, Path, Path]:
        source = self.root / "legacy-track.wav"
        source.write_bytes(b"legacy audio fixture")
        proxy = self.root / "legacy-proxy.wav"
        proxy.write_bytes(b"legacy proxy fixture")
        payload = copy.deepcopy(payload or self._fixture(source=source))
        payload["source_path"] = str(source)
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.localappdata)}, clear=False):
            with mock.patch.object(self.analysis, "analyze_cached", return_value=payload):
                with mock.patch.object(self.analysis, "summarize", return_value="legacy summary"):
                    with mock.patch.object(self.api, "_ensure_music_proxy", return_value=proxy):
                        response = asyncio.run(
                            self.api.music_analyze(
                                self.api.MusicAnalyzeRequest(
                                    path=str(source), approved_roots=[str(self.root)]
                                )
                            )
                        )
        return response, source, proxy

    def test_legacy_analyze_preserves_metadata_shape_without_peaks(self) -> None:
        response, source, proxy = self._legacy_response()
        expected = self._fixture(source=source)
        expected.pop("peaks")
        expected.update(
            {
                "ok": True,
                "summary": "legacy summary",
                "proxy_path": str(proxy),
                "proxy_bytes": proxy.stat().st_size,
                "schema": self.analysis.SCHEMA,
            }
        )
        self.assertEqual(response, expected)
        self.assertNotIn("peaks", response)

    def test_legacy_analyze_retains_intentional_source_and_proxy_paths(self) -> None:
        response, source, proxy = self._legacy_response()
        self.assertEqual(response["source_path"], str(source))
        self.assertEqual(response["proxy_path"], str(proxy))

    def _write_legacy_cache(self, source: Path, *, track_sha256: str = _SHA) -> dict:
        cache_dir = self.localappdata / "hermes" / "film-suite" / "analysis"
        cache_dir.mkdir(parents=True, exist_ok=True)
        payload = self._fixture(source=source, track_sha256=track_sha256)
        (cache_dir / f"{track_sha256}.json").write_text(
            json.dumps(payload, ensure_ascii=False), encoding="utf-8"
        )
        (cache_dir / f"{track_sha256}.wav").write_bytes(b"legacy proxy fixture")
        return payload

    def test_legacy_peaks_returns_cached_pair_and_never_analyzes_on_miss(self) -> None:
        source = self.root / "cached-track.wav"
        source.write_bytes(b"cached audio fixture")
        digest = self.analysis._sha256_file(source)
        cached = self._write_legacy_cache(source, track_sha256=digest)
        cached["peaks"] = [[-0.5, 0.75]]
        cache_file = self.localappdata / "hermes" / "film-suite" / "analysis" / f"{digest}.json"
        cache_file.write_text(json.dumps(cached), encoding="utf-8")
        miss = self.root / "uncached-track.wav"
        miss.write_bytes(b"uncached audio fixture")
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.localappdata)}, clear=False):
            with mock.patch.object(self.analysis, "analyze_cached", side_effect=AssertionError("analysis called")) as analyzer:
                hit = asyncio.run(
                    self.api.music_peaks(
                        self.api.MusicPeaksRequest(path=str(source), approved_roots=[str(self.root)])
                    )
                )
                miss_response = asyncio.run(
                    self.api.music_peaks(
                        self.api.MusicPeaksRequest(path=str(miss), approved_roots=[str(self.root)])
                    )
                )
        analyzer.assert_not_called()
        self.assertEqual(hit["peaks"], cached["peaks"])
        self.assertEqual(hit["duration"], cached["duration"])
        self.assertEqual(hit["buckets_per_sec"], 200)
        self.assertEqual(miss_response, {"error": "Song not analysed."})

    def test_legacy_hermes_music_tools_keep_their_registered_public_outputs(self) -> None:
        track = self.root / "tool-track.wav"
        analysis = {
            "schema": "flux3.music/6",
            "duration": 12.0,
            "identified_recording": None,
            "tempo_global": {"bpm": 123.0, "status": "fixed", "source": "signal", "confidence": 0.8},
            "tempo_curve_status": "normalized",
            "meter": {"value": 4, "status": "fixed", "source": "signal", "confidence": 0.9},
            "sections": [
                {"start": 0.0, "end": 6.0, "label": "A", "source": "signal"},
                {"start": 6.0, "end": 12.0, "label": "B", "source": "catalog"},
            ],
            "beats": [0.0, 1.0, 6.0],
            "downbeats": [0.0, 4.0],
            "accents": [
                {"time": 1.0, "strength": 0.4, "salience": 0.2},
                {"time": 2.0, "strength": 0.9, "salience": 0.8},
            ],
            "key": "C",
            "mode": "major",
            "key_confidence": 0.7,
            "brightness": {"hz": 1000.0, "normalized": 0.3},
            "integer_spans": [{"bars": 4, "seconds": 8.0}],
        }

        class Context:
            def __init__(self) -> None:
                self.registrations: dict[str, dict] = {}

            def register_tool(self, **kwargs) -> None:
                self.registrations[kwargs["name"]] = kwargs

        context = Context()
        self.tools.register(context)
        names = {
            "continuo_music_analyze",
            "continuo_music_describe",
            "continuo_music_events",
            "continuo_music_spans",
        }
        self.assertTrue(names <= set(context.registrations))
        music_registrations = {
            name for name, registration in context.registrations.items()
            if registration["toolset"] == "continuo_music"
        }
        self.assertEqual(
            music_registrations - names,
            {"continuo_music_state", "continuo_music_action"},
        )
        # The Image pane tools live in their own toolset and never join Music's.
        route_registrations = {
            name for name, registration in context.registrations.items()
            if registration["toolset"] == "continuo"
        }
        self.assertTrue({"continuo_video_submit", "continuo_image_submit", "continuo_music_evidence_read"} <= route_registrations)
        self.assertEqual(
            set(context.registrations) - music_registrations - route_registrations,
            # Was: only the three Image pane tools. w1-frame adds the suite page bridge (continuo_suite_state /
            # continuo_suite_action), which reads and switches the frame's page; still an exact set.
            {"continuo_image_state", "continuo_image_catalog", "continuo_image_action",
             "continuo_suite_state", "continuo_suite_action"},
        )
        with mock.patch.object(self.tools, "_analysis", return_value=(track, analysis)):
            with mock.patch.object(self.tools.music_analysis, "summarize", return_value="tool summary"):
                outputs = {
                    name: json.loads(registration["handler"](args))
                    for name, registration, args in (
                        (
                            "continuo_music_analyze",
                            context.registrations["continuo_music_analyze"],
                            {"path": str(track)},
                        ),
                        (
                            "continuo_music_describe",
                            context.registrations["continuo_music_describe"],
                            {"path": str(track), "start": 0.0, "end": 4.0},
                        ),
                        (
                            "continuo_music_events",
                            context.registrations["continuo_music_events"],
                            {"path": str(track), "start": 0.0, "end": 4.0, "kinds": ["beat", "section"], "limit": 10},
                        ),
                        (
                            "continuo_music_spans",
                            context.registrations["continuo_music_spans"],
                            {"path": str(track), "min_s": 5.0, "max_s": 10.0},
                        ),
                    )
                }

        self.assertEqual(
            outputs["continuo_music_analyze"],
            {
                "ok": True,
                "path": str(track),
                "schema": "flux3.music/6",
                "duration": 12.0,
                "identified_recording": None,
                "tempo": analysis["tempo_global"],
                "tempo_curve_status": "normalized",
                "meter": analysis["meter"],
                "sections": analysis["sections"],
                "event_counts": {"beats": 3, "downbeats": 2, "accents": 2},
                "key": {"name": "C", "mode": "major", "confidence": 0.7, "planning_constraint": False},
                "brightness": {"hz": 1000.0, "normalized": 0.3},
                "integer_spans": analysis["integer_spans"],
                "summary": "tool summary",
            },
        )
        self.assertEqual(
            outputs["continuo_music_describe"],
            {
                "ok": True,
                "path": str(track),
                "range": {"start": 0.0, "end": 4.0, "duration": 4.0},
                "identified_recording": None,
                "tempo": analysis["tempo_global"],
                "meter": analysis["meter"],
                "sections": [analysis["sections"][0]],
                "strongest_accents": [
                    {"kind": "accent", "time": 2.0, "strength": 0.9, "salience": 0.8},
                    {"kind": "accent", "time": 1.0, "strength": 0.4, "salience": 0.2},
                ],
                "event_counts": {"accent": 2, "beat": 2, "downbeat": 2, "section": 1},
                "caution": None,
            },
        )
        self.assertEqual(
            outputs["continuo_music_events"],
            {
                "ok": True,
                "path": str(track),
                "range": {"start": 0.0, "end": 4.0},
                "kinds": ["beat", "section"],
                "events": [
                    {"kind": "beat", "time": 0.0},
                    {"kind": "section", "time": 0.0, "label": "A", "source": "signal"},
                    {"kind": "beat", "time": 1.0},
                ],
                "total": 3,
                "truncated": False,
            },
        )
        self.assertEqual(
            outputs["continuo_music_spans"],
            {
                "ok": True,
                "path": str(track),
                "constraints": {"min_s": 5.0, "max_s": 10.0},
                "bar_math_supported": True,
                "integer_durations": analysis["integer_spans"],
                "section_ranges": [
                    {"start": 0.0, "end": 6.0, "duration": 6.0, "section": "A", "source": "signal"},
                    {"start": 6.0, "end": 12.0, "duration": 6.0, "section": "B", "source": "catalog"},
                ],
                "caution": None,
            },
        )

    def test_legacy_response_retains_catalog_selected_tempo_and_meter(self) -> None:
        payload = self._fixture()
        payload["tempo_global"] = {
            "bpm": 128.0,
            "candidates": [
                {
                    "bpm": 128.0,
                    "confidence": 0.97,
                    "relation": "primary",
                    "selected_for_grid": True,
                    "source": "recording_catalog",
                }
            ],
            "confidence": 0.97,
            "source": "recording_catalog",
            "status": "fixed",
        }
        payload["meter"] = {
            "value": 3,
            "candidates": [{"value": 3, "label": "3/4"}],
            "confidence": 0.91,
            "assumed": False,
            "regions": [],
            "source": "recording_catalog",
            "status": "fixed",
        }
        response, _source, _proxy = self._legacy_response(payload)
        self.assertEqual(response["tempo_global"], payload["tempo_global"])
        self.assertEqual(response["meter"], payload["meter"])
        self.assertEqual(response["tempo_global"]["source"], "recording_catalog")
        self.assertEqual(response["meter"]["source"], "recording_catalog")

    def _neutral_import_and_read(self, *, track_sha256: str = _SHA) -> tuple[dict, dict, Path]:
        source = self.root / "neutral-source.wav"
        source.write_bytes(b"neutral import source")
        self._write_legacy_cache(source, track_sha256=track_sha256)
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.localappdata)}, clear=False):
            imported = asyncio.run(
                self.api.music_evidence_import_v6(
                    self.api.MusicEvidenceImportRequest(track_sha256=track_sha256)
                )
            )
            self.assertTrue(imported["ok"])
            read = asyncio.run(
                self.api.music_evidence_read(
                    self.api.MusicEvidenceReadRequest(
                        track_sha256=track_sha256,
                        evidence_id=imported["evidence_id"],
                    )
                )
            )
        return imported, read, source

    def test_integer_spans_remain_in_legacy_only_and_are_excluded_from_neutral(self) -> None:
        legacy, _source, _proxy = self._legacy_response()
        imported, read, _neutral_source = self._neutral_import_and_read()
        self.assertIn("integer_spans", legacy)
        self.assertNotIn('"integer_spans"', json.dumps(imported, sort_keys=True))
        self.assertNotIn('"integer_spans"', json.dumps(read, sort_keys=True))

    def test_only_neutral_responses_are_path_free_while_legacy_keeps_paths(self) -> None:
        legacy, legacy_source, legacy_proxy = self._legacy_response()
        imported, read, _neutral_source = self._neutral_import_and_read()
        legacy_text = json.dumps(legacy, sort_keys=True)
        neutral_text = json.dumps([imported, read], sort_keys=True)
        self.assertIn('"source_path"', legacy_text)
        self.assertIn('"proxy_path"', legacy_text)
        self.assertEqual(legacy["source_path"], str(legacy_source))
        self.assertEqual(legacy["proxy_path"], str(legacy_proxy))
        self.assertNotIn('"source_path"', neutral_text)
        self.assertNotIn('"proxy_path"', neutral_text)
        self.assertIn("source_path_removed", neutral_text)

    def test_legacy_music_routes_and_tools_never_execute_generation_providers(self) -> None:
        source = self.root / "provider-free-track.wav"
        source.write_bytes(b"provider-free audio")
        analysis = self._fixture(source=source)
        tool_args = {
            "continuo_music_analyze": {"path": str(source)},
            "continuo_music_describe": {"path": str(source), "start": 0.0, "end": 4.0},
            "continuo_music_events": {"path": str(source), "start": 0.0, "end": 4.0},
            "continuo_music_spans": {"path": str(source), "min_s": 5.0, "max_s": 20.0},
        }
        provider_failure = AssertionError("generation provider executed")
        with mock.patch.object(self.api.flux3_provider, "submit", side_effect=provider_failure) as managed_submit:
            with mock.patch.object(self.api._comfy_provider_module, "comfy_submit", side_effect=provider_failure) as comfy_submit:
                with mock.patch.object(self.api._comfy_provider_module, "comfy_submit_v4", side_effect=provider_failure) as comfy_submit_v4:
                    self._legacy_response(analysis)
                    with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.localappdata)}, clear=False):
                        miss = self.root / "provider-free-miss.wav"
                        miss.write_bytes(b"provider-free miss")
                        with mock.patch.object(self.analysis, "analyze_cached", side_effect=provider_failure) as analyzer:
                            result = asyncio.run(
                                self.api.music_peaks(
                                    self.api.MusicPeaksRequest(
                                        path=str(miss), approved_roots=[str(self.root)]
                                    )
                                )
                            )
                        self.assertEqual(result, {"error": "Song not analysed."})
                    with mock.patch.object(self.tools, "_analysis", return_value=(source, analysis)):
                        with mock.patch.object(self.tools.music_analysis, "summarize", return_value="tool summary"):
                            for name, args in tool_args.items():
                                handler = next(row[4] for row in self.tools._TOOLS if row[0] == name)
                                self.assertTrue(json.loads(handler(args))["ok"])
        managed_submit.assert_not_called()
        comfy_submit.assert_not_called()
        comfy_submit_v4.assert_not_called()

    def test_legacy_routes_and_tools_do_not_implicitly_import_or_write_neutral_state(self) -> None:
        source = self.root / "no-migration-track.wav"
        source.write_bytes(b"no migration audio")
        analysis = self._fixture(source=source)
        neutral_root = self.home / "film-suite" / "music"
        evidence_store_module = self.api._music_core_module("evidence_store")
        scratch_store_module = self.api._music_core_module("scratch_store")
        importer_module = self.api._music_core_module("import_v6")
        tool_args = {
            "continuo_music_analyze": {"path": str(source)},
            "continuo_music_describe": {"path": str(source), "start": 0.0, "end": 4.0},
            "continuo_music_events": {"path": str(source), "start": 0.0, "end": 4.0},
            "continuo_music_spans": {"path": str(source), "min_s": 5.0, "max_s": 20.0},
        }
        forbidden = AssertionError("implicit neutral migration")
        with mock.patch.object(importer_module, "import_v6", side_effect=forbidden) as importer:
            with mock.patch.object(evidence_store_module.EvidenceStore, "publish_pair", side_effect=forbidden) as publish_pair:
                with mock.patch.object(scratch_store_module.ScratchStore, "write", side_effect=forbidden) as scratch_write:
                    self._legacy_response(analysis)
                    miss = self.root / "no-migration-miss.wav"
                    miss.write_bytes(b"no migration miss")
                    with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.localappdata)}, clear=False):
                        result = asyncio.run(
                            self.api.music_peaks(
                                self.api.MusicPeaksRequest(
                                    path=str(miss), approved_roots=[str(self.root)]
                                )
                            )
                        )
                    self.assertEqual(result, {"error": "Song not analysed."})
                    with mock.patch.object(self.tools, "_analysis", return_value=(source, analysis)):
                        with mock.patch.object(self.tools.music_analysis, "summarize", return_value="tool summary"):
                            for name, args in tool_args.items():
                                handler = next(row[4] for row in self.tools._TOOLS if row[0] == name)
                                self.assertTrue(json.loads(handler(args))["ok"])
        importer.assert_not_called()
        publish_pair.assert_not_called()
        scratch_write.assert_not_called()
        self.assertFalse(neutral_root.exists())

    def test_proxy_path_is_present_only_on_legacy_responses(self) -> None:
        legacy, _legacy_source, legacy_proxy = self._legacy_response()
        imported, read, neutral_source = self._neutral_import_and_read()
        waveform = asyncio.run(
            self.api.music_waveform(
                self.api.MusicWaveformRequest(
                    track_sha256=_SHA,
                    evidence_id=imported["evidence_id"],
                )
            )
        )
        self.assertEqual(legacy["proxy_path"], str(legacy_proxy))
        self.assertNotIn('"proxy_path"', json.dumps(imported, sort_keys=True))
        self.assertNotIn('"proxy_path"', json.dumps(read, sort_keys=True))
        self.assertNotIn('"proxy_path"', json.dumps(waveform, sort_keys=True))
        self.assertNotIn(str(neutral_source), json.dumps(waveform, sort_keys=True))


if __name__ == "__main__":
    unittest.main(verbosity=2)
