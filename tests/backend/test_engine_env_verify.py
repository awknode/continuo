"""``engine_env.py verify`` compares a live engine venv with its lock, read-only (lane w8-envs item 3).

Offline: ``uv pip freeze`` is a stub; the engine folder is a temp dir holding only an empty venv python
file.  Equal -> ``OK``, exit 0.  One changed version, one extra, one missing -> each one line, exit 1.
The stub records every argv: verify runs ``uv pip freeze`` and nothing else, and the folder's bytes
are unchanged afterwards.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "engine_env.py"
LOCK = ROOT / "scripts" / "engine-locks" / "beat-this.txt"


def _load():
    if not SCRIPT.is_file():
        raise AssertionError("no scripts/engine_env.py")
    spec = importlib.util.spec_from_file_location("engine_env_verify_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _lock_freeze() -> str:
    return "".join(line.split(" ")[0] + "\n" for line in LOCK.read_text(encoding="utf-8").splitlines()
                   if line and not line.startswith(("#", " ")))


class _Stub:
    def __init__(self, freeze: str):
        self.freeze, self.calls = freeze, []

    def __call__(self, argv):
        argv = [str(a) for a in argv]
        self.calls.append(argv)
        if argv[1:3] != ["pip", "freeze"]:
            raise AssertionError(f"verify ran something other than uv pip freeze: {argv}")
        return subprocess.CompletedProcess(argv, 0, "Using Python 3.10.20 environment at: X\n" + self.freeze, "")


class VerifyTest(unittest.TestCase):
    def setUp(self):
        self.env = _load()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.edir = Path(self.tmp.name) / "beat-this"
        py = self.env.venv_python(self.edir / "venv")
        py.parent.mkdir(parents=True)
        py.write_bytes(b"")
        (self.edir / "engine.json").write_text('{"schema": "studio.beat-engine/1"}', encoding="utf-8")

    def _snapshot(self):
        return {p.relative_to(self.edir).as_posix(): p.read_bytes() for p in self.edir.rglob("*") if p.is_file()}

    def _main(self, freeze: str):
        stub = _Stub(freeze)
        before = self._snapshot()
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = self.env.main(["verify", str(self.edir), str(LOCK)], runner=stub)
        self.assertEqual(self._snapshot(), before, "verify changed the engine folder")
        self.assertEqual(len(stub.calls), 1)
        self.assertEqual(stub.calls[0][1:4], ["pip", "freeze", "--python"])
        self.assertEqual(Path(stub.calls[0][4]), self.env.venv_python(self.edir / "venv"))
        return code, buf.getvalue().splitlines()

    def test_equal_is_ok(self):
        self.assertEqual(self._main(_lock_freeze()), (0, ["OK"]))

    def test_equal_ignores_order_and_name_spelling(self):
        lines = _lock_freeze().splitlines()[::-1]
        lines = [l.replace("beat-this==", "Beat_This==").replace("typing-extensions==", "typing_extensions==") for l in lines]
        self.assertEqual(self._main("\n".join(lines) + "\n"), (0, ["OK"]))

    def test_changed_extra_missing_each_reported(self):
        freeze = _lock_freeze().replace("numpy==2.2.6\n", "numpy==2.3.0\n").replace("soxr==1.1.0\n", "")
        freeze += "requests==2.34.2\n"
        code, lines = self._main(freeze)
        self.assertEqual(code, 1)
        self.assertEqual(lines, ["version numpy 2.2.6 -> 2.3.0", "extra requests==2.34.2", "missing soxr==1.1.0"])

    def test_unhashable_install_is_drift(self):
        code, lines = self._main(_lock_freeze() + "mylib @ file:///C:/x/mylib-1.0-py3-none-any.whl\n")
        self.assertEqual(code, 1)
        self.assertEqual(lines, ["unhashable mylib (local file or url)"])

    def test_no_venv_is_drift_without_running_anything(self):
        os.remove(self.env.venv_python(self.edir / "venv"))
        stub = _Stub("")
        code, lines = self.env.verify(self.edir, LOCK, runner=stub)
        self.assertEqual((code, stub.calls), (1, []))
        self.assertTrue(lines[0].startswith("missing venv python"))


if __name__ == "__main__":
    unittest.main()
