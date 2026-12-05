"""Engine installers fetch their own third-party code at a pinned commit (lane w7-rest item 1).

Offline only: every remote is a ``file://`` clone (of the bench clones when this machine has them, and
of small synthetic repositories otherwise) and ``GIT_ALLOW_PROTOCOL=file`` makes any network URL fail.
A correct sha installs and is recorded; a wrong sha, a short sha and a force-moved branch are refused
with a message that names the pin.  The installers are never run against the live engine folders.
"""
from __future__ import annotations

import hashlib
import importlib.util
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
BENCH = Path(os.environ.get("FILM_SUITE_BENCH_SRC") or "bench-src-not-set")  # the bench clone (not in the repository)
GIT_ENV = {"GIT_ALLOW_PROTOCOL": "file", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1"}


def _load(name: str):
    spec = importlib.util.spec_from_file_location(f"{name.replace('-', '_')}_under_test", SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _git(*args: str, cwd: Path | None = None) -> str:
    env = {**os.environ, **GIT_ENV, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t"}
    out = subprocess.run(["git", "-c", "core.autocrlf=false", *args], cwd=cwd, capture_output=True, text=True, env=env)
    if out.returncode != 0:
        raise AssertionError(f"git {args}: {out.stderr}")
    return out.stdout.strip()


def _file_url(path: Path) -> str:
    return "file://" + path.resolve().as_posix()


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class _Offline(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        patch = mock.patch.dict(os.environ, GIT_ENV)
        patch.start()
        self.addCleanup(patch.stop)

    def tearDown(self):
        subprocess.run(["attrib", "-R", "/S", str(self.dir / "*")], capture_output=True) if os.name == "nt" else None
        self.tmp.cleanup()

    def bench_remote(self, name: str) -> Path:
        """A bare file:// remote cloned from this machine's bench clone (the pinned commit lives there)."""
        src = BENCH / name
        if not (src / ".git").exists():
            self.skipTest(f"no bench clone of {name} on this machine ({src})")
        bare = self.dir / "remotes" / f"{name}.git"
        if not bare.exists():
            _git("clone", "-q", "--bare", str(src), str(bare))
        return bare

    def synthetic_remote(self) -> tuple[Path, str]:
        """A bare remote with one commit on main; returns (bare, sha)."""
        bare = self.dir / "syn.git"
        work = self.dir / "syn-work"
        _git("init", "-q", "--bare", "-b", "main", str(bare))
        _git("init", "-q", "-b", "main", str(work))
        (work / "code.py").write_bytes(b"print('pinned')\n")
        _git("add", "code.py", cwd=work)
        _git("commit", "-q", "-m", "one", cwd=work)
        _git("push", "-q", str(bare), "main", cwd=work)
        return bare, _git("rev-parse", "HEAD", cwd=work)


class PinnedSourceTest(_Offline):
    def setUp(self):
        super().setUp()
        self.mod = _load("pinned_source")

    def test_correct_sha_checks_out_only_named_paths(self):
        bare, sha = self.synthetic_remote()
        dest = self.dir / "out"
        self.assertEqual(self.mod.fetch_pinned("syn", _file_url(bare), sha, dest, ["code.py"]), sha)
        self.assertEqual((dest / "code.py").read_bytes(), b"print('pinned')\n")
        # idempotent: a second run over the same folder re-verifies the pin
        self.assertEqual(self.mod.fetch_pinned("syn", _file_url(bare), sha, dest, ["code.py"]), sha)

    def test_wrong_sha_is_refused(self):
        bare, _sha_ok = self.synthetic_remote()
        with self.assertRaises(SystemExit) as caught:
            self.mod.fetch_pinned("syn", _file_url(bare), "1" * 40, self.dir / "out", ["code.py"])
        self.assertIn("pinned commit " + "1" * 40 + " is not available", str(caught.exception))
        self.assertIn("refusing to install", str(caught.exception))

    def test_short_sha_is_refused(self):
        bare, sha = self.synthetic_remote()
        with self.assertRaises(SystemExit) as caught:
            self.mod.fetch_pinned("syn", _file_url(bare), sha[:12], self.dir / "out", ["code.py"])
        self.assertIn("full 40-character commit sha", str(caught.exception))

    def test_moved_branch_is_refused(self):
        bare, old = self.synthetic_remote()
        work = self.dir / "syn-work"
        (work / "code.py").write_bytes(b"print('moved')\n")
        _git("commit", "-q", "--amend", "-am", "rewritten", cwd=work)
        _git("push", "-q", "-f", str(bare), "main", cwd=work)
        _git("reflog", "expire", "--expire=now", "--all", cwd=bare)
        _git("gc", "-q", "--prune=now", cwd=bare)
        with self.assertRaises(SystemExit) as caught:
            self.mod.fetch_pinned("syn", _file_url(bare), old, self.dir / "out", ["code.py"])
        self.assertIn(f"pinned commit {old} is not available", str(caught.exception))
        self.assertIn("branch was moved", str(caught.exception))

    def test_network_url_never_reached_in_tests(self):
        with self.assertRaises(SystemExit) as caught:
            self.mod.fetch_pinned("net", "https://github.com/joonson/syncnet_python", "907c0b579c2e2d83f0eae1b2ac9e720cde4e5623",
                                  self.dir / "out", ["LICENSE.md"])
        self.assertIn("not allowed", str(caught.exception))  # GIT_ALLOW_PROTOCOL=file: the transport refused


class SongInstallerSourcesTest(_Offline):
    def setUp(self):
        super().setUp()
        self.inst = _load("install-song-engine")

    def test_pin_table_and_default_remote_is_the_url(self):
        self.assertEqual(self.inst.SOURCES, {"ADTOF-pytorch": {"url": "https://github.com/xavriley/ADTOF-pytorch",
                                                               "commit": "85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9"}})
        mod = _load("pinned_source")
        self.assertEqual(mod.remote_for("ADTOF-pytorch", self.inst.SOURCES["ADTOF-pytorch"]["url"], None),
                         "https://github.com/xavriley/ADTOF-pytorch")
        text = (SCRIPTS / "install-song-engine.py").read_text(encoding="utf-8")
        self.assertNotIn("scratch", text)  # no machine-local source folder anywhere
        self.assertNotIn("--adtof-src", text)

    def test_file_remote_installs_pinned_code_and_records_it(self):
        bare = self.bench_remote("ADTOF-pytorch")
        sources = {"ADTOF-pytorch": {**self.inst.SOURCES["ADTOF-pytorch"], "url": _file_url(bare)}}
        edir = self.dir / "engine"
        got = self.inst.fetch_sources(edir, None, sources)
        self.assertEqual(got["ADTOF-pytorch"]["commit"], "85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9")
        checkout = Path(got["ADTOF-pytorch"]["dir"])
        self.assertFalse(list(checkout.rglob("*.pth")), "the repository's bundled weights were checked out")
        vendor = self.inst.vendor_adtof(checkout / self.inst.ADTOF_DIR, edir)
        for name, want in self.inst.ADTOF_SOURCES.items():
            self.assertEqual(_sha(vendor / "adtof_pytorch" / name), want, name)

    def test_source_root_offline_and_wrong_pin_refused(self):
        bare = self.bench_remote("ADTOF-pytorch")
        root = self.dir / "clones"
        _git("clone", "-q", str(bare), str(root / "ADTOF-pytorch"))
        got = self.inst.fetch_sources(self.dir / "engine", root)
        self.assertEqual(got["ADTOF-pytorch"]["fetched_from"], str(root / "ADTOF-pytorch"))
        self.assertEqual(got["ADTOF-pytorch"]["url"], "https://github.com/xavriley/ADTOF-pytorch")
        wrong = {"ADTOF-pytorch": {**self.inst.SOURCES["ADTOF-pytorch"], "commit": "0" * 40}}
        with self.assertRaises(SystemExit) as caught:
            self.inst.fetch_sources(self.dir / "engine2", root, wrong)
        self.assertIn("ADTOF-pytorch: pinned commit " + "0" * 40, str(caught.exception))
        with self.assertRaises(SystemExit) as caught:
            self.inst.fetch_sources(self.dir / "engine3", self.dir / "empty")
        self.assertIn("no local clone", str(caught.exception))


class SceneInstallerSourcesTest(_Offline):
    def setUp(self):
        super().setUp()
        self.inst = _load("install-scene-engine")

    def test_pin_table(self):
        self.assertEqual({k: (v["url"], v["commit"]) for k, v in self.inst.SOURCES.items()}, {
            "OmniShotCut": ("https://github.com/UVA-Computer-Vision-Lab/OmniShotCut", "40ecf12a0f6ace617680cf22b74da0bef4af3c21"),
            "syncnet_python": ("https://github.com/joonson/syncnet_python", "907c0b579c2e2d83f0eae1b2ac9e720cde4e5623"),
        })
        text = (SCRIPTS / "install-scene-engine.py").read_text(encoding="utf-8")
        self.assertNotIn("scratch", text)
        self.assertNotIn("--vendor-from", text)

    def test_file_remotes_install_and_vendor_copy_works(self):
        sources = {name: {**pin, "url": _file_url(self.bench_remote(name))} for name, pin in self.inst.SOURCES.items()}
        edir = self.dir / "engine"
        got = self.inst.fetch_sources(edir, None, sources)
        self.assertEqual({k: v["commit"] for k, v in got.items()},
                         {k: v["commit"] for k, v in self.inst.SOURCES.items()})
        self.inst.copy_vendor(edir, edir / "src")
        vendor = edir / "vendor"
        self.assertTrue((vendor / "omnishotcut" / "engine.py").is_file())
        self.assertIn("pretrained = False", (vendor / "omnishotcut" / "architecture" / "backbone.py").read_text(encoding="utf-8"))
        self.assertTrue((vendor / "SyncNetModel.py").is_file())
        self.assertTrue((vendor / "LICENSE-OmniShotCut").is_file() and (vendor / "LICENSE-syncnet").is_file())
        self.assertFalse((edir / "src" / "syncnet_python" / "run_pipeline.py").exists(), "sparse checkout took more than named")

    def test_wrong_pin_refused(self):
        sources = {name: {**pin, "url": _file_url(self.bench_remote(name))} for name, pin in self.inst.SOURCES.items()}
        sources["syncnet_python"]["commit"] = "f" * 40
        with self.assertRaises(SystemExit) as caught:
            self.inst.fetch_sources(self.dir / "engine", None, sources)
        self.assertIn("syncnet_python: pinned commit " + "f" * 40, str(caught.exception))


if __name__ == "__main__":
    unittest.main()
