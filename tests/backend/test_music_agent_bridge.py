from __future__ import annotations

import importlib.util
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[2]
AGENT_PATH = ROOT / "backend" / "film-suite" / "__init__.py"
MODULE_NAME = "artist_agent_studio_music_agent_bridge_test"


def load_agent():
    spec = importlib.util.spec_from_file_location(MODULE_NAME, AGENT_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load agent plugin: {AGENT_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def snapshot():
    return {
        "schema": "studio.music-ui-state/1",
        "context_key": "no-project",
        "context_epoch": "ctx_1",
        "project_id": None,
        "active_tab": "music",
        "surface_visible": True,
        "track": {"selected": True, "name": "song.mp3", "sha256": "a" * 64},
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


class MusicAgentBridgeToolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.agent = load_agent()
        cls.bridge = cls.agent.music_bridge

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))
        self.window_id = "win_" + "9" * 32
        self.store.write_snapshot(self.window_id, snapshot())
        self.patch = mock.patch.object(self.agent, "_music_bridge_store", return_value=self.store)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def test_state_tool_returns_fresh_renderer_state(self):
        result = json.loads(self.agent._handle_music_state({}))
        self.assertTrue(result["ok"])
        self.assertEqual(result["windows"][0]["window_id"], self.window_id)
        self.assertEqual(result["windows"][0]["state"]["transport"]["ready"], True)
        self.assertNotIn(str(self.tmp.name), json.dumps(result))

    def test_action_tool_returns_renderer_ack_not_backend_acceptance(self):
        action = self.store.enqueue_action(self.window_id, "seek", {"position": 3.25}, 1, "ctx_1")
        ack = self.store.ack_action(
            self.window_id,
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
        with mock.patch.object(self.store, "enqueue_action", return_value=action), mock.patch.object(
            self.store, "consume_ack", return_value=ack
        ):
            result = json.loads(
                self.agent._handle_music_action(
                    {
                        "window_id": self.window_id,
                        "action": "seek",
                        "payload": {"position": 3.25},
                    }
                )
            )
        self.assertTrue(result["ok"])
        self.assertEqual(result["status"], "acknowledged")
        self.assertEqual(result["action_id"], action["action_id"])
        self.assertEqual(result["applied"], {"logical_time": 3.25})

    def test_action_tool_waits_for_a_renderer_worker_ack(self):
        def renderer_worker():
            deadline = time.monotonic() + 2.0
            pending = []
            while time.monotonic() < deadline and not pending:
                pending = self.store.pending_actions(self.window_id, since=0, context_epoch="ctx_1")
                if not pending:
                    time.sleep(0.01)
            self.assertTrue(pending)
            self.store.ack_action(
                self.window_id,
                pending[0]["action_id"],
                {
                    "ok": True,
                    "reason_code": None,
                    "message": None,
                    "applied": {"logical_time": 4.0},
                    "revision": 2,
                    "context_epoch": "ctx_1",
                },
            )

        worker = threading.Thread(target=renderer_worker)
        worker.start()
        result = json.loads(
            self.agent._handle_music_action(
                {
                    "window_id": self.window_id,
                    "action": "seek",
                    "payload": {"position": 4.0},
                }
            )
        )
        worker.join(timeout=2.0)
        self.assertTrue(result["ok"])
        self.assertEqual(result["status"], "acknowledged")
        self.assertEqual(result["applied"], {"logical_time": 4.0})

    def test_action_tool_rejects_ambiguous_or_stale_target(self):
        other = "win_" + "8" * 32
        self.store.write_snapshot(other, snapshot())
        result = json.loads(
            self.agent._handle_music_action(
                {"action": "pause", "payload": {}}
            )
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["reason_code"], "music_window_ambiguous")
