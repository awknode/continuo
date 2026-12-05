"""Song-analysis engine (lane w6-song item 2): installer weight checks and the runner's JSON protocol.

The installer must refuse a model file whose sha256 differs from its pin (scripts/engine_models.py) and must never
copy one; the runner answers a bad request with ok=false and exit 2 before importing torch.  Downloading a missing
file: tests/backend/test_w43_engine_models.py.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INSTALLER = ROOT / "scripts" / "install-song-engine.py"
RUNNER = ROOT / "backend" / "film-suite" / "dashboard" / "music_core" / "song_map_runner.py"


def _load_installer():
    if not INSTALLER.is_file():
        return None
    spec = importlib.util.spec_from_file_location("install_song_engine_under_test", INSTALLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SongEngineInstallerTest(unittest.TestCase):
    def _fake_models(self, root: Path, inst, corrupt: str | None = None) -> dict:
        """The real folder and file names with synthetic content, written under ``root``; returns their table."""
        table = {}
        for folder in inst.WEIGHTS.values():
            files = {}
            for rel in inst.engine_models.MODELS[folder]["files"]:
                path = root / folder / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                data = f"{folder}/{rel}".encode()
                path.write_bytes(data)
                files[rel] = (len(data), hashlib.sha256(data).hexdigest())
            table[folder] = {"sources": ["https://unused.invalid/"], "revision": "r", "licence": "x", "files": files}
        if corrupt:
            (root / corrupt).write_bytes(b"changed")
        return table

    @staticmethod
    def _no_network(request, timeout=None):
        raise AssertionError(f"the network was asked for {request.full_url}")

    def test_installer_exists_with_schema_and_pins(self):
        inst = _load_installer()
        self.assertIsNotNone(inst, "no scripts/install-song-engine.py")
        self.assertEqual(inst.SCHEMA, "studio.song-engine/1")
        # w8-envs: the hand-written PINS lists became hash locks; every package of both flavours is ==version + sha256
        for cpu in (False, True):
            _header, reqs = inst.engine_env.read_lock(inst.engine_env.lock_path(inst.ENGINE, cpu))
            self.assertTrue(reqs and all(v and h for v, h in reqs.values()), "unpinned or unhashed package")
        self.assertEqual(set(inst.ENGINE_IDS), {"drums", "melody", "words", "sections", "novelty", "loudness", "events"})
        self.assertEqual(inst.ENGINE_IDS["drums"], "adtof-frame-rnn")
        self.assertEqual(inst.ENGINE_IDS["melody"], "rmvpe-onnx")
        self.assertEqual(inst.ENGINE_IDS["words"], "qwen3-forcedaligner-0.6b")
        self.assertEqual(inst.ENGINE_IDS["sections"], "songformer-hx8")  # B1 winner

    def test_weights_checked_in_place_against_their_pins(self):
        inst = _load_installer()
        self.assertIsNotNone(inst, "no scripts/install-song-engine.py")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            table = self._fake_models(root, inst)
            out = inst.check_weights(root, opener=self._no_network, models=table)
            rmvpe = out["rmvpe"]["files"]["rmvpe.onnx"]
            self.assertEqual(Path(rmvpe["path"]), root / "rmvpe" / "rmvpe.onnx")  # read in place, not copied
            self.assertEqual(rmvpe["sha256"], hashlib.sha256(b"rmvpe/rmvpe.onnx").hexdigest())

    def test_mismatching_weight_is_refused(self):
        inst = _load_installer()
        self.assertIsNotNone(inst, "no scripts/install-song-engine.py")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            table = self._fake_models(root, inst, corrupt="adtof-pytorch/adtof_frame_rnn_pytorch_weights.pth")
            with self.assertRaises(SystemExit) as caught:
                inst.check_weights(root, opener=self._no_network, models=table)
            self.assertIn("sha256 mismatch", str(caught.exception))


class SongRunnerProtocolTest(unittest.TestCase):
    def test_bad_request_answers_json_and_exits(self):
        self.assertTrue(RUNNER.is_file(), "no song_map_runner.py")
        proc = subprocess.run([sys.executable, str(RUNNER)], input=json.dumps({"schema": "nope"}), capture_output=True,
                              text=True, timeout=60)
        self.assertEqual(proc.returncode, 2)
        answer = json.loads(proc.stdout.strip().splitlines()[-1])
        self.assertEqual(answer, {"schema": "studio.song-runner-result/1", "ok": False, "reason": "bad_request"})

    def test_runner_forces_offline_before_imports(self):
        self.assertTrue(RUNNER.is_file(), "no song_map_runner.py")
        text = RUNNER.read_text(encoding="utf-8")
        self.assertLess(text.index('os.environ["HF_HUB_OFFLINE"] = "1"'), text.index("import torch"))
        for fix in ("fix 1", "fix 2", "fix 3"):  # Qwen3-FA (B4) and SongFormer (B1) carry their fixes
            self.assertIn(fix, text)
        self.assertIn("fix 4", text)


if __name__ == "__main__":
    unittest.main()
