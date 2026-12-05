"""HER-048: the Image and Music bridges list only live windows, like the suite bridge.

A window that has not reported for STALE_WINDOW_SECONDS (1 h, the suite bridge's
value) is removed on read together with its pending actions, acks and views; the
agent state tools return only connected windows.
"""
from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
DASHBOARD = ROOT / "backend" / "film-suite" / "dashboard"
AGENT_PATH = ROOT / "backend" / "film-suite" / "__init__.py"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


from tests.backend.test_image_bridge import snapshot as image_snapshot  # noqa: E402
from tests.backend.test_music_agent_bridge import snapshot as music_snapshot  # noqa: E402

LIVE, QUIET, DEAD = ("win_" + c * 32 for c in "abc")


def _age_record(path: Path, seconds: float) -> None:
    record = json.loads(path.read_text(encoding="utf-8"))
    record["observed_at"] -= seconds
    path.write_text(json.dumps(record), encoding="utf-8")


class StoreForgetsDeadWindowsTests(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.now = [2_000_000.0]
        self.kinds = {
            "image": (_load("p5_brg_image_bridge", DASHBOARD / "image_bridge.py"), image_snapshot, "ImageBridgeStore", "generate", {}),
            "music": (_load("p5_brg_music_bridge", DASHBOARD / "music_bridge.py"), music_snapshot, "MusicBridgeStore", "seek", {"position": 1.0}),
        }
        self.suite = _load("p5_brg_suite_bridge", DASHBOARD / "routes" / "shared" / "suite_bridge.py")

    def test_same_constant_as_the_suite_bridge(self) -> None:
        for kind, (module, *_rest) in self.kinds.items():
            with self.subTest(kind=kind):
                self.assertEqual(module.STALE_WINDOW_SECONDS, self.suite.STALE_WINDOW_SECONDS)
                self.assertEqual(module.STALE_WINDOW_SECONDS, 3600.0)

    def test_window_silent_for_an_hour_is_removed_on_read_with_actions_acks_and_views(self) -> None:
        for kind, (module, snap, cls, action, payload) in self.kinds.items():
            with self.subTest(kind=kind):
                store = getattr(module, cls)(self.root / kind, clock=lambda: self.now[0])
                for window in (LIVE, QUIET, DEAD):
                    store.write_snapshot(window, snap())
                # The dead window has a pending action, an ack and a view left over.
                store.enqueue_action(DEAD, action, payload)
                acted = store.enqueue_action(DEAD, action, payload)
                (store.action_dir / DEAD / "acks").mkdir(parents=True, exist_ok=True)
                (store.action_dir / DEAD / "acks" / f"{acted['action_id']}.json").write_text("{}", encoding="utf-8")
                (store.action_dir / DEAD / "views").mkdir(parents=True, exist_ok=True)
                (store.action_dir / DEAD / "views" / f"{acted['action_id']}.json").write_text("{}", encoding="utf-8")
                live_action = store.enqueue_action(LIVE, action, payload)
                _age_record(store.state_dir / f"{QUIET}.json", 1800.0)
                _age_record(store.state_dir / f"{DEAD}.json", 3601.0)
                rows = store.list_snapshots(max_age_seconds=20.0, forget_after_seconds=module.STALE_WINDOW_SECONDS)
                self.assertEqual([row["window_id"] for row in rows], [LIVE, QUIET])
                self.assertEqual([row["connected"] for row in rows], [True, False])
                self.assertFalse((store.state_dir / f"{DEAD}.json").exists())
                self.assertFalse((store.action_dir / DEAD).exists())
                self.assertTrue((store.state_dir / f"{QUIET}.json").exists())
                self.assertEqual([row["action_id"] for row in store.pending_actions(LIVE)], [live_action["action_id"]])

    def test_targeted_read_of_a_dead_window_also_removes_it(self) -> None:
        for kind, (module, snap, cls, action, payload) in self.kinds.items():
            with self.subTest(kind=kind):
                store = getattr(module, cls)(self.root / f"{kind}-one", clock=lambda: self.now[0])
                store.write_snapshot(DEAD, snap())
                store.enqueue_action(DEAD, action, payload)
                _age_record(store.state_dir / f"{DEAD}.json", 7200.0)
                self.assertEqual(store.list_snapshots(DEAD, forget_after_seconds=module.STALE_WINDOW_SECONDS), [])
                self.assertFalse((store.state_dir / f"{DEAD}.json").exists())
                self.assertFalse((store.action_dir / DEAD).exists())


    def test_window_past_the_daily_prune_loses_its_fresh_pending_actions_too(self) -> None:
        # Bench finding: a window silent for 30 h whose actions folder held a newer pending file kept that folder,
        # because the 24 h prune removed the state file first and then judged the folder by its own age.
        for kind, (module, snap, cls, action, payload) in self.kinds.items():
            with self.subTest(kind=kind):
                module._PRUNED_AT.clear()
                store = getattr(module, cls)(self.root / f"{kind}-day", clock=lambda: self.now[0])
                store.write_snapshot(LIVE, snap())
                store.write_snapshot(DEAD, snap())
                module._PRUNED_AT.clear()
                store.enqueue_action(DEAD, action, payload)
                path = store.state_dir / f"{DEAD}.json"
                _age_record(path, 108_000.0)
                os.utime(path, (self.now[0] - 108_000.0,) * 2)
                rows = store.list_snapshots(max_age_seconds=20.0, forget_after_seconds=module.STALE_WINDOW_SECONDS)
                self.assertEqual([row["window_id"] for row in rows], [LIVE])
                self.assertFalse(path.exists())
                self.assertFalse((store.action_dir / DEAD).exists())

class StateToolsListOnlyLiveWindowsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        load_repository_plugin_api()  # puts hermes-agent (hermes_constants) on sys.path
        cls.agent = _load("p5_brg_agent", AGENT_PATH)

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        env = mock.patch.dict(os.environ, {"HERMES_HOME": tmp.name})
        env.start()
        self.addCleanup(env.stop)

    def check(self, store, snap, handler) -> None:
        # The restart picture seen on the bench: one live window, two from earlier sessions.
        for window in (LIVE, QUIET, DEAD):
            store.write_snapshot(window, snap())
        _age_record(store.state_dir / f"{QUIET}.json", 86_000.0)
        _age_record(store.state_dir / f"{DEAD}.json", 4000.0)
        result = json.loads(handler({}))
        self.assertTrue(result["ok"])
        self.assertEqual([row["window_id"] for row in result["windows"]], [LIVE])
        self.assertEqual(result["count"], 1)
        self.assertTrue(result["has_fresh_window"])
        self.assertEqual(sorted(path.stem for path in store.state_dir.glob("win_*.json")), [LIVE])
        # A window that is quiet but younger than an hour is not listed and not removed.
        _age_record(store.state_dir / f"{LIVE}.json", 120.0)
        result = json.loads(handler({}))
        self.assertEqual((result["windows"], result["count"], result["has_fresh_window"]), ([], 0, False))
        self.assertTrue((store.state_dir / f"{LIVE}.json").exists())

    def test_image_state_returns_exactly_the_connected_window(self) -> None:
        store = self.agent._image_bridge_store()
        self.check(store, image_snapshot, self.agent._handle_image_state)

    def test_music_state_returns_exactly_the_connected_window(self) -> None:
        store = self.agent._music_bridge_store()
        self.check(store, music_snapshot, self.agent._handle_music_state)


if __name__ == "__main__":
    unittest.main()
