"""Engine installers install only from their hash lock and write a receipt (lane w8-envs item 2).

Offline, no real install: each installer's ``install_packages`` runs against a stub runner that
answers ``python -c platform``, ``uv --version`` and ``uv pip freeze`` and records every argv.  The
install argv must be exactly ``uv pip install --python <py> --require-hashes -r <lock> --index-url ...
--extra-index-url <lock's torch index> --index-strategy unsafe-best-match --exclude-newer <lock date>``
with nothing else (no extra package names), and the receipt carries every key with the lock's sha256.
"""
from __future__ import annotations

import hashlib
import importlib.util
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
LOCKS = SCRIPTS / "engine-locks"
INSTALLERS = {"install-song-engine": "song-analysis", "install-scene-engine": "scene-analysis",
              "install-beat-engine": "beat-this"}
RECEIPT_KEYS = {"schema", "lock", "lock_sha256", "python_version", "uv_version", "exclude_newer", "freeze_sha256"}


def _load(name: str):
    spec = importlib.util.spec_from_file_location(f"{name.replace('-', '_')}_envtest", SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _header(lock: Path) -> dict:
    out = {}
    for line in lock.read_text(encoding="utf-8").splitlines():
        if line.startswith("# ") and ": " in line:
            key, _sep, value = line[2:].partition(": ")
            out.setdefault(key, value)
    return out


def _lock_freeze(lock: Path) -> str:
    """What `uv pip freeze` prints for a venv that holds exactly the lock."""
    return "".join(line.split(" ")[0] + "\n" for line in lock.read_text(encoding="utf-8").splitlines()
                   if line and not line.startswith(("#", " ")))


class StubRunner:
    def __init__(self, freeze: str, python: str = "3.10.20", uv: str = "uv 0.12.17 (635500036 2026-09-18)"):
        self.freeze, self.python, self.uv, self.calls = freeze, python, uv, []

    def __call__(self, argv):
        argv = [str(a) for a in argv]
        self.calls.append(argv)
        if argv[1:3] == ["-c", "import platform; print(platform.python_version())"]:
            out = self.python + "\n"
        elif argv[1:] == ["--version"]:
            out = self.uv + "\n"
        elif argv[1:3] == ["pip", "freeze"]:
            out = self.freeze
        elif argv[1:3] == ["pip", "install"]:
            out = ""
        else:
            raise AssertionError(f"unexpected command {argv}")
        return subprocess.CompletedProcess(argv, 0, out, "")

    def installs(self):
        return [c for c in self.calls if c[1:3] == ["pip", "install"]]


class InstallerLockTest(unittest.TestCase):
    def _case(self, script: str, engine: str, cpu_only: bool):
        inst = _load(script)
        self.assertTrue(hasattr(inst, "install_packages"), f"{script}: no install_packages (installs without a lock)")
        lock = LOCKS / (f"{engine}.cpu.txt" if cpu_only else f"{engine}.txt")
        header = _header(lock)
        stub = StubRunner(_lock_freeze(lock))
        py = "C:/x/venv/Scripts/python.exe"
        rec = inst.install_packages("uv", py, cpu_only, runner=stub)
        self.assertEqual(stub.installs(), [[
            "uv", "pip", "install", "--python", py, "--require-hashes", "-r", str(lock),
            "--index-url", "https://pypi.org/simple", "--extra-index-url", header["extra-index-url"],
            "--index-strategy", "unsafe-best-match", "--exclude-newer", header["exclude-newer"]]])
        self.assertEqual(header["extra-index-url"],
                         "https://download.pytorch.org/whl/" + ("cpu" if cpu_only else "cu128"))
        self.assertTrue(RECEIPT_KEYS <= set(rec), f"receipt keys {sorted(rec)}")
        self.assertEqual(rec["schema"], "studio.engine-env/1")
        self.assertEqual(rec["lock"], lock.name)
        self.assertEqual(rec["lock_sha256"], hashlib.sha256(lock.read_bytes()).hexdigest())
        self.assertEqual(rec["python_version"], "3.10.20")
        self.assertEqual(rec["uv_version"], "0.12.17")
        self.assertEqual(rec["exclude_newer"], header["exclude-newer"])
        sorted_freeze = "\n".join(sorted(_lock_freeze(lock).split())) + "\n"
        self.assertEqual(rec["freeze_sha256"], hashlib.sha256(sorted_freeze.encode()).hexdigest())
        return inst

    def test_every_installer_installs_only_from_its_lock_cuda(self):
        for script, engine in INSTALLERS.items():
            with self.subTest(installer=script):
                self._case(script, engine, cpu_only=False)

    def test_every_installer_installs_only_from_its_lock_cpu(self):
        for script, engine in INSTALLERS.items():
            with self.subTest(installer=script):
                self._case(script, engine, cpu_only=True)

    def test_installer_source_has_no_unlocked_install(self):
        for script in INSTALLERS:
            with self.subTest(installer=script):
                text = (SCRIPTS / f"{script}.py").read_text(encoding="utf-8")
                self.assertNotIn('"pip", "install"', text, "a second, unlocked pip install")
                self.assertNotIn("TORCH_PINS", text)
                self.assertNotIn("--extra-index-url", text)
                self.assertIn('record["env"]', text, "engine.json gets no env receipt")

    def test_wrong_python_and_drift_after_install_are_refused(self):
        inst = _load("install-beat-engine")
        lock = LOCKS / "beat-this.txt"
        with self.assertRaises(SystemExit) as caught:
            inst.install_packages("uv", "py", False, runner=StubRunner(_lock_freeze(lock), python="3.10.19"))
        self.assertIn("is not the lock's 3.10.20", str(caught.exception))
        drifted = _lock_freeze(lock).replace("numpy==2.2.6", "numpy==2.3.0")
        stub = StubRunner(drifted)
        with self.assertRaises(SystemExit) as caught:
            inst.install_packages("uv", "py", False, runner=stub)
        self.assertIn("version numpy 2.2.6 -> 2.3.0", str(caught.exception))
        self.assertEqual(len(stub.installs()), 1)

    def test_venv_python_comes_from_the_lock(self):
        for script, engine in INSTALLERS.items():
            with self.subTest(installer=script):
                inst = _load(script)
                self.assertEqual(inst.PYTHON, _header(LOCKS / f"{engine}.txt")["python"])


if __name__ == "__main__":
    unittest.main()
