"""Engine environments are hash-locked from the live venvs (lane w8-envs item 1).

Offline: reads only the committed files under ``scripts/engine-locks``.  For each analysis engine
there is a lock (``<engine>.txt``, the installed CUDA set) and a CPU twin (``<engine>.cpu.txt``, the
same versions with the torch family's local tag ``+cpu``), plus the live ``uv pip freeze`` it was
compiled from (``<engine>.freeze.txt``, paths stripped).  Every requirement is ``==`` with at least one
``--hash=sha256:``; the names in each lock equal the freeze; the header names engine, Python, uv,
indexes, index strategy, the ``--exclude-newer`` date, the source and the exceptions.
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCKS = ROOT / "scripts" / "engine-locks"
ENGINES = ("song-analysis", "scene-analysis", "beat-this")
HEADER_KEYS = ("engine", "python", "uv", "index-url", "extra-index-url", "index-strategy", "exclude-newer",
               "source", "exceptions")
TORCH_FAMILY = {"torch", "torchaudio", "torchvision"}
_REQ = re.compile(r"^([a-z0-9][a-z0-9-]*)==([^\s\\;]+)")
_HASH = re.compile(r"--hash=sha256:[0-9a-f]{64}")


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _read_lock(path: Path) -> tuple[dict, dict]:
    """(header {key: value}, {name: (version, [hashes])}) parsed independently of scripts/engine_env.py."""
    header, reqs, current = {}, {}, None
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            m = re.match(r"#\s*([a-z-]+):\s*(.*)$", line)
            if m and current is None:
                header.setdefault(m.group(1), m.group(2).strip())
            continue
        if line.startswith("--hash="):
            if current is None or not _HASH.fullmatch(line.rstrip(" \\")):
                raise AssertionError(f"{path.name}: stray or malformed hash line {line!r}")
            reqs[current][1].append(line.rstrip(" \\"))
            continue
        m = _REQ.match(line)
        if not m:
            raise AssertionError(f"{path.name}: requirement without '==' or unparsable: {line!r}")
        current = m.group(1)
        if current in reqs:
            raise AssertionError(f"{path.name}: {current} twice")
        reqs[current] = (m.group(2), [])
    return header, reqs


def _read_freeze(path: Path) -> dict:
    out = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        name, sep, version = line.partition("==")
        if not sep:
            raise AssertionError(f"{path.name}: freeze line without '==': {line!r}")
        if ":\\" in line or ":/" in line or "file:" in line:
            raise AssertionError(f"{path.name}: a local path was left in the freeze: {line!r}")
        out[_norm(name)] = version
    return out


class EngineLockTest(unittest.TestCase):
    def test_every_engine_has_lock_cpu_twin_and_freeze(self):
        for engine in ENGINES:
            for name in (f"{engine}.txt", f"{engine}.cpu.txt", f"{engine}.freeze.txt"):
                self.assertTrue((LOCKS / name).is_file(), f"missing scripts/engine-locks/{name}")

    def test_every_requirement_is_pinned_and_hashed(self):
        for engine in ENGINES:
            for name in (f"{engine}.txt", f"{engine}.cpu.txt"):
                with self.subTest(lock=name):
                    _header, reqs = _read_lock(LOCKS / name)
                    self.assertGreater(len(reqs), 10, name)
                    for req, (version, hashes) in reqs.items():
                        self.assertTrue(version, f"{name}: {req} has no version")
                        self.assertGreaterEqual(len(hashes), 1, f"{name}: {req}=={version} has no --hash=sha256")

    def test_lock_names_and_versions_equal_the_live_freeze(self):
        for engine in ENGINES:
            freeze = _read_freeze(LOCKS / f"{engine}.freeze.txt")
            _h, cuda = _read_lock(LOCKS / f"{engine}.txt")
            _h, cpu = _read_lock(LOCKS / f"{engine}.cpu.txt")
            with self.subTest(engine=engine):
                self.assertEqual(set(cuda), set(freeze), f"{engine}.txt names != freeze")
                self.assertEqual(set(cpu), set(freeze), f"{engine}.cpu.txt names != freeze")
                self.assertEqual({k: v[0] for k, v in cuda.items()}, freeze, f"{engine}.txt versions != freeze")
                for name, version in freeze.items():
                    want = version.replace("+cu128", "+cpu") if name in TORCH_FAMILY else version
                    self.assertEqual(cpu[name][0], want, f"{engine}.cpu.txt {name}")
                self.assertIn("torch", freeze)
                self.assertTrue(freeze["torch"].endswith("+cu128"), freeze["torch"])

    def test_header_names_everything_the_install_depends_on(self):
        for engine in ENGINES:
            for name, index in ((f"{engine}.txt", "https://download.pytorch.org/whl/cu128"),
                                (f"{engine}.cpu.txt", "https://download.pytorch.org/whl/cpu")):
                with self.subTest(lock=name):
                    header, _reqs = _read_lock(LOCKS / name)
                    for key in HEADER_KEYS:
                        self.assertIn(key, header, f"{name}: header has no '# {key}:'")
                    self.assertEqual(header["engine"], engine)
                    self.assertRegex(header["python"], r"^3\.10\.\d+$")
                    self.assertRegex(header["uv"], r"^\d+\.\d+\.\d+$")
                    self.assertEqual(header["index-url"], "https://pypi.org/simple")
                    self.assertEqual(header["extra-index-url"], index)
                    self.assertEqual(header["index-strategy"], "unsafe-best-match")
                    self.assertRegex(header["exclude-newer"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
                    self.assertIn("live venv freeze", header["source"])
                    self.assertEqual(header["exceptions"], "none")  # nothing unhashable was dropped silently


if __name__ == "__main__":
    unittest.main()
