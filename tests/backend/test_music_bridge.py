from __future__ import annotations

import asyncio
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
BRIDGE_PATH = REPOSITORY_ROOT / "backend" / "film-suite" / "dashboard" / "music_bridge.py"
BRIDGE_MODULE_NAME = "artist_agent_studio_music_bridge_test"


def load_bridge_module():
    spec = importlib.util.spec_from_file_location(BRIDGE_MODULE_NAME, BRIDGE_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load bridge module: {BRIDGE_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class MusicBridgeStoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = load_bridge_module()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))

    @staticmethod
    def snapshot(**overrides):
        state = {
            "schema": "studio.music-ui-state/1",
            "context_key": "no-project",
            "context_epoch": "ctx_1",
            "project_id": None,
            "active_tab": "music",
            "surface_visible": True,
            "track": {
                "selected": True,
                "name": "song.mp3",
                "sha256": "a" * 64,
            },
            "analysis": {"status": "ready", "available": True, "duration": 12.5},
            "selection": {"start": 1.0, "end": 6.0},
            "transport": {
                "status": "ready_paused",
                "ready": True,
                "playing": False,
                "logical_time": 1.0,
                "media_duration": 12.5,
                "error_code": None,
            },
            "notice": {"tone": "info", "text": "Ready"},
        }
        state.update(overrides)
        return state

    def test_snapshot_round_trip_is_revisioned_and_does_not_expose_store_path(self) -> None:
        first = self.store.write_snapshot("win_" + "1" * 32, self.snapshot())
        second = self.store.write_snapshot("win_" + "1" * 32, self.snapshot())
        changed = self.store.write_snapshot(
            "win_" + "1" * 32,
            self.snapshot(transport={**self.snapshot()["transport"], "playing": True}),
        )

        self.assertEqual(first["revision"], 1)
        self.assertEqual(second["revision"], 1)
        self.assertEqual(changed["revision"], 2)
        rows = self.store.list_snapshots()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["state"]["track"]["name"], "song.mp3")
        self.assertNotIn(str(self.tmp.name), json.dumps(rows))

    def test_playback_time_ticks_do_not_advance_semantic_action_revision(self) -> None:
        window_id = "win_" + "7" * 32
        initial = self.store.write_snapshot(window_id, self.snapshot())
        playing = self.store.write_snapshot(
            window_id,
            self.snapshot(transport={**self.snapshot()["transport"], "playing": True, "logical_time": 1.5}),
        )
        tick = self.store.write_snapshot(
            window_id,
            self.snapshot(transport={**self.snapshot()["transport"], "playing": True, "logical_time": 2.0}),
        )
        paused = self.store.write_snapshot(
            window_id,
            self.snapshot(transport={**self.snapshot()["transport"], "playing": False, "logical_time": 2.0}),
        )

        self.assertEqual(initial["revision"], 1)
        self.assertEqual(playing["revision"], 2)
        self.assertEqual(tick["revision"], 2)
        self.assertEqual(paused["revision"], 3)

    def test_action_is_pending_until_renderer_ack_then_is_consumable_once(self) -> None:
        window_id = "win_" + "2" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(
            window_id,
            "seek",
            {"position": 3.25},
            expected_revision=1,
            context_epoch="ctx_1",
        )

        pending = self.store.pending_actions(window_id, since=action["created_at"] - 0.01)
        self.assertEqual([row["action_id"] for row in pending], [action["action_id"]])
        ack = self.store.ack_action(
            window_id,
            action["action_id"],
            {
                "ok": True,
                "reason_code": None,
                "message": None,
                "applied": {"logical_time": 3.25},
                "revision": 2,
                "context_epoch": "ctx_1",
            },
        )
        self.assertTrue(ack["ok"])
        self.assertEqual(self.store.pending_actions(window_id, since=0), [])
        self.assertEqual(self.store.consume_ack(window_id, action["action_id"]), ack)
        self.assertIsNone(self.store.consume_ack(window_id, action["action_id"]))

    def test_stale_snapshot_is_reported_without_claiming_live_connection(self) -> None:
        now = 100.0
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name), clock=lambda: now)
        window_id = "win_" + "3" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        self.store.clock = lambda: 120.0

        rows = self.store.list_snapshots(max_age_seconds=10)
        self.assertEqual(rows[0]["freshness"], "stale")
        self.assertFalse(rows[0]["connected"])
        self.assertEqual(rows[0]["age_seconds"], 20.0)

    def test_rejects_unknown_state_fields_and_unsupported_actions(self) -> None:
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.write_snapshot("win_" + "4" * 32, self.snapshot(private_path="C:/secret"))
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.enqueue_action("win_" + "4" * 32, "run_generation", {}, None, None)

    @staticmethod
    def music_block(**overrides):
        block = {
            "key": {"name": "A", "mode": "minor", "sure": True},
            "accents": {"count": 12, "strongest": [{"time": 8.0, "level": 1.0}, {"time": 16.0, "level": 0.786}]},
            "energy": {"points": 600, "peak_time": 19.85},
            "layers": {"accents": True, "energy": False},
            "timing": {"state": "dirty", "preview_bpm": 128.0, "bar_one": 0.9375},
        }
        block.update(overrides)
        return block

    def test_optional_music_block_round_trips_and_old_snapshots_stay_valid(self) -> None:
        window_id = "win_" + "8" * 32
        plain = self.store.write_snapshot(window_id, self.snapshot())
        self.assertNotIn("music", plain["state"])
        record = self.store.write_snapshot(window_id, self.snapshot(music=self.music_block()))
        self.assertEqual(record["revision"], 2, "a changed music block is a semantic change")
        self.assertEqual(self.store.list_snapshots()[0]["state"]["music"], self.music_block())
        self.store.write_snapshot(window_id, self.snapshot(music=self.music_block(key=None, timing={"state": "none", "preview_bpm": None, "bar_one": None})))

    def test_music_block_is_strict_and_path_free(self) -> None:
        bad_blocks = [
            {**self.music_block(), "path": "C:/secret.wav"},
            self.music_block(key={"name": "H", "mode": "minor", "sure": True}),
            self.music_block(key={"name": "A", "mode": "dorian", "sure": True}),
            self.music_block(key={"name": "A", "mode": "minor", "sure": True, "confidence": 0.82}),
            self.music_block(accents={"count": 1, "strongest": [{"time": 1.0, "level": 1.5}]}),
            self.music_block(accents={"count": 9, "strongest": [{"time": i, "level": 0.5} for i in range(9)]}),
            self.music_block(accents={"count": True, "strongest": []}),
            self.music_block(energy={"points": 3, "peak_time": float("nan")}),
            self.music_block(layers={"accents": True}),
            self.music_block(layers={"accents": True, "energy": "yes"}),
            self.music_block(timing={"state": "published", "preview_bpm": None, "bar_one": None}),
            self.music_block(timing={"state": "dirty", "preview_bpm": -1, "bar_one": None}),
        ]
        for index, block in enumerate(bad_blocks):
            with self.subTest(index=index), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot("win_" + "9" * 32, self.snapshot(music=block))

    def test_music_tempo_trust_block_round_trips_and_is_strict(self) -> None:
        # fs-beat agent parity: the one tempo trust word plus engine/decoder/status the UI shows.
        tempo = {"word": "varies", "reason": "tempo_changes", "status": "variable", "meter_status": "ambiguous",
                 "engine": "beat_this", "decoder": "minimal"}
        window_id = "win_" + "b" * 32
        self.store.write_snapshot(window_id, self.snapshot(music={**self.music_block(), "tempo": tempo}))
        stored = self.store.list_snapshots(window_id)[0]
        self.assertEqual(stored["state"]["music"]["tempo"], tempo)
        for bad in ({**tempo, "word": "certain"}, {**tempo, "engine": "madmom"}, {**tempo, "reason": "C:/x.wav"},
                    {k: v for k, v in tempo.items() if k != "decoder"}, {**tempo, "confidence": 0.9}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot("win_" + "8" * 32, self.snapshot(music={**self.music_block(), "tempo": bad}))

    def test_set_layers_action_accepts_only_known_boolean_layers(self) -> None:
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(window_id, "set_layers", {"accents": False}, None, None)
        self.assertEqual(action["payload"], {"accents": False})
        both = self.store.enqueue_action(window_id, "set_layers", {"accents": True, "energy": False}, None, None)
        self.assertEqual(both["payload"], {"accents": True, "energy": False})
        for payload in ({}, {"waveform": False}, {"accents": 1}, {"energy": "off"}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "set_layers", payload, None, None)

    def test_set_rows_action_takes_the_complete_hidden_list(self) -> None:
        # w7-spur: the Music track heads (eyes, "+ N hidden") for the agent; the page applies the same rule.
        window_id = "win_" + "b" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(window_id, "set_rows", {"hidden": ["kick", "sections", "kick"]}, None, None)
        self.assertEqual(action["payload"], {"hidden": ["kick", "sections"]})
        self.assertEqual(self.store.enqueue_action(window_id, "set_rows", {"hidden": []}, None, None)["payload"], {"hidden": []})
        for payload in ({}, {"hidden": "kick"}, {"hidden": ["Kick"]}, {"hidden": ["../x"]}, {"hidden": [1]}, {"hidden": [], "x": 1},
                        {"hidden": ["r%d" % i for i in range(41)]}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "set_rows", payload, None, None)

    def test_keyboard_parity_actions_take_no_payload(self) -> None:
        # P8 parity: the I / O / F keys are mark_in, mark_out and fit_selection for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        for name in ("mark_in", "mark_out", "fit_selection"):
            with self.subTest(action=name):
                action = self.store.enqueue_action(window_id, name, {}, None, None)
                self.assertEqual((action["action"], action["payload"]), (name, {}))
                with self.assertRaises(self.bridge.MusicBridgeValidationError):
                    self.store.enqueue_action(window_id, name, {"time": 1.0}, None, None)


    def test_clear_range_action_takes_no_payload(self) -> None:
        # fs-inout: Alt+X (no IN-OUT: the whole song) is clear_range for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(window_id, "clear_range", {}, None, None)
        self.assertEqual((action["action"], action["payload"]), ("clear_range", {}))
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.enqueue_action(window_id, "clear_range", {"start": 0}, None, None)

    def test_analyse_actions_take_an_optional_engine(self) -> None:
        # fs-inout (E18): the agent's Analyse / Stop on the page.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        self.assertEqual(self.store.enqueue_action(window_id, "analyse", {}, None, None)["payload"], {})
        self.assertEqual(self.store.enqueue_action(window_id, "analyse", {"engine": "librosa"}, None, None)["payload"], {"engine": "librosa"})
        self.assertEqual(self.store.enqueue_action(window_id, "stop_analysis", {}, None, None)["payload"], {})
        for bad in ({"engine": "madmom"}, {"engine": "beat_this", "x": 1}):
            with self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "analyse", bad, None, None)

    def test_play_song_action_takes_no_payload(self) -> None:
        # fs-music4 L5-02: Space (the whole song from the playhead) is play_song for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(window_id, "play_song", {}, None, None)
        self.assertEqual((action["action"], action["payload"]), ("play_song", {}))
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.enqueue_action(window_id, "play_song", {"from": 3.0}, None, None)

    def test_set_snap_action_takes_one_boolean(self) -> None:
        # fs-music4 L5-04: the Snap toggle (N) is set_snap {enabled} for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        action = self.store.enqueue_action(window_id, "set_snap", {"enabled": False}, None, None)
        self.assertEqual((action["action"], action["payload"]), ("set_snap", {"enabled": False}))
        for payload in ({}, {"enabled": 0}, {"enabled": True, "beats": True}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "set_snap", payload, None, None)

    def test_grid_correction_actions_are_bounded(self) -> None:
        # fs-music4 S3: x2/3 x3/4 x4/3 x1.5, nudge +-ms and Beat here, the inspector's buttons for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        for factor, canonical in (("2/3", "2/3"), ("3/4", "3/4"), ("4/3", "4/3"), ("3/2", "3/2"), (1.5, "3/2"), (0.75, "3/4")):
            with self.subTest(factor=factor):
                action = self.store.enqueue_action(window_id, "set_tempo_factor", {"factor": factor}, None, None)
                self.assertEqual(action["payload"], {"factor": canonical})
        # p12-aud item 5 (AUD-008): 2 (x2) is now a factor; 3 stays refused.
        for payload in ({}, {"factor": 3}, {"factor": "x2"}, {"factor": True}, {"factor": "3/2", "bpm": 120}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "set_tempo_factor", payload, None, None)
        self.assertEqual(self.store.enqueue_action(window_id, "nudge_grid", {"ms": -10}, None, None)["payload"], {"ms": -10.0})
        for payload in ({}, {"ms": 0}, {"ms": 1001}, {"ms": -1001}, {"ms": "10"}, {"ms": float("nan")}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.enqueue_action(window_id, "nudge_grid", payload, None, None)
        self.assertEqual(self.store.enqueue_action(window_id, "beat_here", {}, None, None)["payload"], {})
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.enqueue_action(window_id, "beat_here", {"time": 3.0}, None, None)

    def test_marker_actions_are_bounded(self) -> None:
        # fs-music4 S4: M / Shift+1-9 / 1-9 / Ctrl-Alt+arrows for the agent.
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        enq = lambda name, payload: self.store.enqueue_action(window_id, name, payload, None, None)["payload"]
        self.assertEqual(enq("add_marker", {}), {"snap": False})
        self.assertEqual(enq("add_marker", {"snap": True}), {"snap": True})
        self.assertEqual(enq("set_cue", {"n": 1}), {"n": 1})
        self.assertEqual(enq("jump_cue", {"n": 9}), {"n": 9})
        self.assertEqual(enq("jump_bars", {"direction": -1, "count": 4}), {"direction": -1, "count": 4})
        for name, payload in (("add_marker", {"snap": 1}), ("add_marker", {"time": 3.0}), ("set_cue", {"n": 0}), ("set_cue", {"n": 10}),
                              ("jump_cue", {"n": True}), ("jump_cue", {}), ("jump_bars", {"direction": 2, "count": 1}),
                              ("jump_bars", {"direction": 1, "count": 0}), ("jump_bars", {"direction": 1})):
            with self.subTest(name=name, payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                enq(name, payload)

    def test_audio_page_actions_are_bounded(self) -> None:
        # w3-audio: Create | Edit and the stems panel for the agent (the same functions as the buttons).
        window_id = "win_" + "a" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        enq = lambda name, payload: self.store.enqueue_action(window_id, name, payload, None, None)["payload"]
        self.assertEqual(enq("set_audio_mode", {"mode": "create"}), {"mode": "create"})
        self.assertEqual(enq("stems", {"do": "separate", "split": "four"}), {"do": "separate", "split": "four"})
        self.assertEqual(enq("stems", {"do": "solo", "stem": "vocals", "on": True}), {"do": "solo", "stem": "vocals", "on": True})
        self.assertEqual(enq("stems", {"do": "to_media"}), {"do": "to_media"})
        for name, payload in (("set_audio_mode", {"mode": "sound"}), ("set_audio_mode", {}), ("stems", {"do": "cancel"}), ("stems", {"do": "separate", "split": "five"}),
                              ("stems", {"do": "solo", "stem": "piano"}), ("stems", {"do": "mute", "stem": "bass", "on": 1}), ("stems", {"do": "play", "path": "C:/x"})):
            with self.subTest(name=name, payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                enq(name, payload)

    def test_effects_actions_are_bounded(self) -> None:
        # The Effects section for the agent: the same functions as its buttons; a chain is a name, never a path or JSON.
        window_id = "win_" + "b" * 32
        self.store.write_snapshot(window_id, self.snapshot())
        enq = lambda name, payload: self.store.enqueue_action(window_id, name, payload, None, None)["payload"]
        for ok in ({"do": "chain", "chain": "warm-master"}, {"do": "loudness", "loudness": "-16"}, {"do": "loudness", "loudness": "off"},
                   {"do": "apply"}, {"do": "apply", "chain": "big-room", "loudness": "chain"}, {"do": "stop"}, {"do": "play"},
                   {"do": "play_source"}, {"do": "to_media"}):
            self.assertEqual(enq("effects", ok), ok)
        for bad in ({"do": "cancel"}, {"do": "chain"}, {"do": "loudness"}, {"do": "chain", "chain": "C:/chains/x.json"},
                    {"do": "chain", "chain": '[{"builtin": "Gain"}]'}, {"do": "chain", "chain": "../x"}, {"do": "loudness", "loudness": "-9"},
                    {"do": "loudness", "loudness": -14}, {"do": "apply", "path": "C:/x"}, {"do": "apply", "chain": 3}, {}):
            with self.subTest(payload=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                enq("effects", bad)

    def test_music_markers_block_is_optional_and_bounded(self) -> None:
        # fs-music4 S4: the snapshot lists this song's Timeline markers (kind music) and hot cues.
        window_id = "win_" + "c" * 32
        row = {"id": "music:" + "c" * 12 + ":cue1", "time": 4.0, "frame": 96, "cue": 1, "by": "artist"}
        self.store.write_snapshot(window_id, self.snapshot(music={**self.music_block(), "markers": [row]}))
        for bad in ([{**row, "id": "m1"}], [{**row, "cue": 10}], [{**row, "by": "x"}], [{**row, "frame": -1}], [{**row, "path": "C:/x"}], "x"):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot(window_id, self.snapshot(music={**self.music_block(), "markers": bad}))

    def test_music_editor_block_is_optional_and_bounded(self) -> None:
        # fs-music4: the snapshot says what the transport plays (song / IN-OUT) and whether Loop is on.
        window_id = "win_" + "c" * 32
        editor = {"play_mode": "song", "loop": False, "snap": True}
        self.store.write_snapshot(window_id, self.snapshot(music={**self.music_block(), "editor": editor}))
        self.assertEqual(self.store.list_snapshots(window_id)[0]["state"]["music"]["editor"], editor)
        self.store.write_snapshot(window_id, self.snapshot(music={**self.music_block(), "editor": {"play_mode": None, "loop": True, "snap": False}}))
        for bad in ({"play_mode": "all", "loop": False, "snap": True}, {"play_mode": "song", "snap": True}, {"play_mode": "song", "loop": 1, "snap": True},
                    {"play_mode": "song", "loop": False}, {"play_mode": "song", "loop": False, "snap": "on"},
                    {"play_mode": "range", "loop": False, "snap": True, "path": "C:/x.wav"}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot("win_" + "9" * 32, self.snapshot(music={**self.music_block(), "editor": bad}))


class MusicBridgeRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.bridge = load_bridge_module()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.api.music_bridge.MusicBridgeStore(Path(self.tmp.name))
        self.patch = mock.patch.object(self.api, "_music_bridge_store", return_value=self.store)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    @staticmethod
    def run_async(awaitable):
        return asyncio.run(awaitable)

    def test_state_actions_and_ack_routes_cross_the_backend_boundary(self) -> None:
        window_id = "win_" + "5" * 32
        state = MusicBridgeStoreTests.snapshot()
        posted = self.run_async(
            self.api.music_bridge_state(
                self.api.MusicBridgeStateRequest(window_id=window_id, state=state)
            )
        )
        self.assertEqual(posted["revision"], 1)
        actions = self.run_async(
            self.api.music_bridge_actions(
                self.api.MusicBridgeActionsRequest(window_id=window_id, since=0, context_epoch="ctx_1")
            )
        )
        self.assertEqual(actions, {"ok": True, "actions": []})
        action = self.store.enqueue_action(window_id, "pause", {}, 1, "ctx_1")
        actions = self.run_async(
            self.api.music_bridge_actions(
                self.api.MusicBridgeActionsRequest(window_id=window_id, since=0, context_epoch="ctx_1")
            )
        )
        self.assertEqual(actions["actions"][0]["action_id"], action["action_id"])
        acked = self.run_async(
            self.api.music_bridge_ack(
                self.api.MusicBridgeAckRequest(
                    window_id=window_id,
                    action_id=action["action_id"],
                    ack={
                        "ok": False,
                        "reason_code": "not_ready",
                        "message": "Audio is not ready.",
                        "applied": None,
                        "revision": 1,
                        "context_epoch": "ctx_1",
                    },
                )
            )
        )
        self.assertEqual(acked["action_id"], action["action_id"])
        self.assertEqual(self.store.pending_actions(window_id, since=0), [])

    def test_http_routes_validate_and_round_trip_the_renderer_envelope(self) -> None:
        import httpx
        from fastapi import FastAPI

        app = FastAPI()
        app.include_router(self.api.router)
        window_id = "win_" + "6" * 32

        async def exercise():
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                state_response = await client.post(
                    "/music/bridge/state",
                    json={"window_id": window_id, "state": MusicBridgeStoreTests.snapshot()},
                )
                actions_response = await client.post(
                    "/music/bridge/actions",
                    json={"window_id": window_id, "since": 0, "context_epoch": "ctx_1"},
                )
                invalid_response = await client.post(
                    "/music/bridge/state",
                    json={"window_id": window_id, "state": {"private_path": "C:/secret"}},
                )
            return state_response, actions_response, invalid_response

        state_response, actions_response, invalid_response = self.run_async(exercise())
        self.assertEqual(state_response.status_code, 200)
        self.assertEqual(state_response.json()["revision"], 1)
        self.assertEqual(actions_response.status_code, 200)
        self.assertEqual(actions_response.json(), {"ok": True, "actions": []})
        self.assertEqual(invalid_response.status_code, 200)
        self.assertEqual(invalid_response.json()["reason_code"], "invalid_music_request")
