"""Lane p13b-aud bench finding: the Beat This! runner runs in the engine's own venv, never with the backend's PYTHONPATH.

Bench (song-a.mp3, real app on the bench home): Analyse with Beat This! answered librosa's 174? BPM and no bars; the
stored engine record said runner_failed with "No module named 'numpy._core._multiarray_umath'" (numpy 2.4.3 = the
plugin's dependency env on the backend's PYTHONPATH, the engine venv has 2.2.6). Reference: `uv run` / an embedded
venv starts its interpreter without the parent's PYTHONPATH. On 9d818dfa subprocess.run had no env (inherited).
"""
from __future__ import annotations

import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import repository_root

PATH = repository_root() / "backend" / "film-suite" / "dashboard" / "music_core" / "beat_engine.py"


def _engine():
    spec = importlib.util.spec_from_file_location("p13b_aud_beat_engine", PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class RunnerEnvTests(unittest.TestCase):
    def test_the_runner_never_sees_the_backends_python_path(self) -> None:
        engine = _engine()
        seen = {}

        def fake_run(args, **kw):
            seen.update(kw)
            raise OSError("stop here")
        record = {"python": "C:/engine/venv/Scripts/python.exe", "runner": "C:/engine/runner.py", "checkpoint": "final0"}
        with mock.patch.dict(os.environ, {"PYTHONPATH": "C:/deps/site-packages", "PYTHONHOME": "C:/py", "VIRTUAL_ENV": "C:/v", "KEEP_ME": "1"}), \
                mock.patch.object(engine, "locate", return_value=record), mock.patch.object(engine, "gpu_memory_used_mb", return_value=None), \
                mock.patch.object(engine, "engine_dir", return_value=Path(os.environ.get("TMPDIR") or ".")), \
                mock.patch.object(engine.subprocess, "run", side_effect=fake_run):
            out = engine.run("C:/song.wav", device="cpu")
        self.assertFalse(out["ok"])
        env = seen.get("env")
        self.assertIsInstance(env, dict, "the runner inherits the backend environment")
        self.assertFalse({"PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV"} & {k.upper() for k in env}, sorted(env)[:8])
        # w39-env made the engine environment an allowlist (engine_process.child_env): an unlisted variable no longer
        # arrives, what the runner needs still does (PATH unchanged, the login name for getpass / torch's cache).
        upper = {k.upper(): v for k, v in env.items()}
        self.assertNotIn("KEEP_ME", upper)
        self.assertEqual(upper.get("PATH"), os.environ.get("PATH"))
        login = [n for n in ("USERNAME", "USER", "LOGNAME") if n in os.environ]
        self.assertTrue(login and all(upper.get(n) == os.environ[n] for n in login), login)


if __name__ == "__main__":
    unittest.main()
