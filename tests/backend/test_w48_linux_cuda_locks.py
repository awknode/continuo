"""PR #10 by @KeyArgo (c71e517, issue #9): Linux GPU engine installs get their own hash locks.

On Linux, torch 2.11.0+cu128 depends on its CUDA runtime as separate wheels (nvidia-*-cu12, cuda-toolkit,
cuda-bindings, cuda-pathfinder, triton); on Windows those ship inside torch, so the CUDA lock (compiled for
x86_64-pc-windows-msvc) lacks them and ``--require-hashes`` refuses the install.  ``<engine>.linux.txt`` is the
CUDA set plus exactly that runtime.

Nothing here can run on Linux with a GPU: the platform is faked through ``sys.platform`` and uv through a fake
runner.  What stays unproven here: the wheels install and torch sees the GPU on Linux.  The contributor measured
that on openSUSE Tumbleweed with an RTX 4070 Ti (Beat This!: install, drift check, smoke 37 beats / 13 downbeats,
``torch.cuda.is_available()``); song and scene locks were compiled, not installed, on his machine.
"""
from __future__ import annotations

import ast
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
LOCKS = ROOT / "scripts" / "engine-locks"
ENGINES = ("song-analysis", "scene-analysis", "beat-this")
# sha256 of scripts/engine-locks/<engine>.linux.txt as pub/pr10 (c71e517) carries them.
PR_LOCK_SHA256 = {
    "beat-this": "4c7b76aa288b3d073a47610eef14ae1bf297e9cea9bd9f1e35c81051abdb6b0b",
    "song-analysis": "fe933c53cba5e873a77c66f7f127b7c7fd44cfb2f81c1157ce36de629253304f",
    "scene-analysis": "0796852033b608e4f36f9a8aee5e3bb000098c491c016845e846d3b2e41d5398",
}
# The runtime torch 2.11.0+cu128 pulls on Linux, as the contributor's locks carry it (19 wheels, the same in all three).
RUNTIME = {
    "cuda-bindings": "12.9.10", "cuda-pathfinder": "1.8.3", "cuda-toolkit": "12.8.1",
    "nvidia-cublas-cu12": "12.8.4.1", "nvidia-cuda-cupti-cu12": "12.8.90", "nvidia-cuda-nvrtc-cu12": "12.8.93",
    "nvidia-cuda-runtime-cu12": "12.8.90", "nvidia-cudnn-cu12": "9.19.0.56", "nvidia-cufft-cu12": "11.3.3.83",
    "nvidia-cufile-cu12": "1.13.1.3", "nvidia-curand-cu12": "10.3.9.90", "nvidia-cusolver-cu12": "11.7.3.90",
    "nvidia-cusparse-cu12": "12.5.8.93", "nvidia-cusparselt-cu12": "0.7.1", "nvidia-nccl-cu12": "2.28.9",
    "nvidia-nvjitlink-cu12": "12.8.93", "nvidia-nvshmem-cu12": "3.4.5", "nvidia-nvtx-cu12": "12.8.90",
    "triton": "3.6.0",
}


@pytest.fixture(scope="module")
def env_mod():
    spec = importlib.util.spec_from_file_location("w48linux_engine_env", ROOT / "scripts" / "engine_env.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- which lock a machine installs ---------------------------------------------------------------------------------

@pytest.mark.parametrize("platform_name, cpu, want", [
    ("linux", False, ".linux.txt"), ("linux", True, ".cpu.txt"),
    ("win32", False, ".txt"), ("win32", True, ".cpu.txt"),
    ("darwin", False, ".macos.txt"), ("darwin", True, ".macos.txt"),
])
def test_each_machine_installs_its_lock(env_mod, monkeypatch, tmp_path, platform_name, cpu, want):
    monkeypatch.setattr(sys, "platform", platform_name)
    for engine in ENGINES:
        assert env_mod.lock_path(engine, cpu, tmp_path) == tmp_path / f"{engine}{want}"


def test_explicit_flags_win_over_the_machine(env_mod, monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "platform", "linux")
    assert env_mod.lock_path("beat-this", False, tmp_path, linux=False) == tmp_path / "beat-this.txt"
    assert env_mod.lock_path("beat-this", False, tmp_path, macos=True) == tmp_path / "beat-this.macos.txt"
    monkeypatch.setattr(sys, "platform", "win32")
    assert env_mod.lock_path("beat-this", False, tmp_path, linux=True) == tmp_path / "beat-this.linux.txt"


# --- the committed locks -------------------------------------------------------------------------------------------

@pytest.mark.parametrize("engine", ENGINES)
def test_the_contributors_linux_lock_is_the_cuda_set_plus_the_runtime(env_mod, engine):
    linux = LOCKS / f"{engine}.linux.txt"
    data = linux.read_bytes()
    assert hashlib.sha256(data).hexdigest() == PR_LOCK_SHA256[engine]  # byte for byte the PR's
    assert b"\r\n" not in data
    lin_h, lin_reqs = env_mod.read_lock(linux)
    win_h, win_reqs = env_mod.read_lock(LOCKS / f"{engine}.txt")
    for key in ("engine", "python", "index-url", "extra-index-url", "index-strategy", "exclude-newer", "exceptions"):
        assert lin_h[key] == win_h[key], key
    assert lin_h["platform"] == "x86_64-unknown-linux-gnu"
    assert lin_h["extra-index-url"] == "https://download.pytorch.org/whl/cu128"
    assert lin_h["source"].endswith("plus torch's Linux CUDA runtime wheels")
    assert all(hashes for _v, hashes in lin_reqs.values())
    win = {name: version for name, (version, _h) in win_reqs.items()}
    lin = {name: version for name, (version, _h) in lin_reqs.items()}
    assert {name: lin[name] for name in win} == win  # every CUDA pin unchanged, torch +cu128 included
    assert {name: v for name, v in lin.items() if name not in win} == RUNTIME
    for name in RUNTIME:
        assert env_mod.LINUX_RUNTIME.match(name), name
    # the shared packages carry the same hashes as the CUDA lock: only the runtime is new
    assert {n: sorted(h) for n, (_v, h) in lin_reqs.items() if n in win} == {n: sorted(h) for n, (_v, h) in win_reqs.items()}


def test_git_keeps_the_linux_locks_lf():
    out = subprocess.run(["git", "-C", str(ROOT), "check-attr", "eol", "--",
                          *(f"scripts/engine-locks/{e}.linux.txt" for e in ENGINES)],
                         capture_output=True, text=True, check=True).stdout
    assert out.count(": eol: lf") == 3, out


def test_the_runtime_hosts_are_disclosed():
    """nvidia-*/cuda-* come from pypi.org, triton from download.pytorch.org: both are already named."""
    hosts = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))["network_hosts"]
    assert "pypi.org" in hosts and "download.pytorch.org" in hosts


# --- how a Linux lock is compiled ----------------------------------------------------------------------------------

def _fake_uv(calls: list, extra: dict, *, uv_version="0.12.17", freeze="numpy==2.2.6\ntorch==2.8.0+cu128\n"):
    """A fake runner for uv / python: pip compile echoes its input with a hash, plus ``extra`` on the Linux platform."""
    def runner(argv):
        argv = [str(a) for a in argv]
        calls.append(argv)
        if argv[1:3] == ["pip", "freeze"]:
            return subprocess.CompletedProcess(argv, 0, freeze, "")
        if argv[1:2] == ["-c"]:
            return subprocess.CompletedProcess(argv, 0, "3.10.11\n", "")
        if argv[1:] == ["--version"]:
            return subprocess.CompletedProcess(argv, 0, f"uv {uv_version}\n", "")
        if argv[1:3] == ["pip", "compile"]:
            src, dst = Path(argv[3]), Path(argv[argv.index("-o") + 1])
            lines = src.read_text(encoding="utf-8").split()
            if argv[argv.index("--python-platform") + 1] == "x86_64-unknown-linux-gnu":
                lines += [f"{n}=={v}" for n, v in extra.items()]
            dst.write_text("".join(f"{line} \\\n    --hash=sha256:{'a' * 64}\n" for line in lines), encoding="utf-8")
            return subprocess.CompletedProcess(argv, 0, "", "")
        raise AssertionError(f"unexpected call {argv}")
    return runner


def _cuda_lock(env_mod, lock_dir: Path, runner) -> Path:
    return env_mod.compile_lock("beat-this", {"numpy": "2.2.6", "torch": "2.8.0+cu128"}, [],
                                env_mod.lock_path("beat-this", False, lock_dir, macos=False, linux=False),
                                flavour="cuda", python="3.10.11", uv_ver="0.12.17",
                                exclude_newer="2026-11-01T00:00:00Z", runner=runner)


def test_write_linux_lock_takes_the_cuda_pins_and_names_its_own_uv(env_mod, tmp_path):
    calls = []
    _cuda_lock(env_mod, tmp_path, _fake_uv(calls, {}))
    out = env_mod.write_linux_lock("beat-this", lock_dir=tmp_path,
                                   runner=_fake_uv(calls, {"nvidia-nccl-cu12": "2.28.9", "triton": "3.6.0"},
                                                   uv_version="0.12.1"))
    assert out == tmp_path / "beat-this.linux.txt"
    header, _ = env_mod.read_lock(out)
    assert header["uv"] == "0.12.1"  # the uv that compiled this lock, not the CUDA lock's 0.12.17
    assert header["python"] == "3.10.11" and header["exclude-newer"] == "2026-11-01T00:00:00Z"
    assert header["platform"] == "x86_64-unknown-linux-gnu"
    assert env_mod.lock_pins(out) == {"numpy": "2.2.6", "torch": "2.8.0+cu128", "nvidia-nccl-cu12": "2.28.9",
                                      "triton": "3.6.0"}
    linux_compile = [c for c in calls if c[1:3] == ["pip", "compile"]][-1]
    assert linux_compile[linux_compile.index("--extra-index-url") + 1] == "https://download.pytorch.org/whl/cu128"
    assert linux_compile[linux_compile.index("--exclude-newer") + 1] == "2026-11-01T00:00:00Z"


@pytest.mark.parametrize("extra", [
    {"requests": "2.32.3"},                     # an unrelated package is never let in
    {"nvidia_nccl_cu12x": "1.0", "pillow": "11.0.0"},
    {"tritonclient": "2.50.0"},                 # the name must be triton, not start with it
    {"cudatoolkit": "11.8"},                    # cuda- with the dash only
])
def test_anything_beyond_the_cuda_runtime_is_refused(env_mod, tmp_path, extra):
    calls = []
    _cuda_lock(env_mod, tmp_path, _fake_uv(calls, {}))
    with pytest.raises(env_mod.EnvError, match="not the frozen set"):
        env_mod.write_linux_lock("beat-this", lock_dir=tmp_path, runner=_fake_uv(calls, extra))


def test_a_changed_pin_on_linux_is_refused(env_mod, tmp_path):
    """The resolver may add the runtime; it may not move a frozen pin, not even one whose name looks like runtime."""
    calls = []
    pins = {"numpy": "2.2.6", "torch": "2.8.0+cu128", "triton": "3.4.0"}

    def runner(argv):
        argv = [str(a) for a in argv]
        calls.append(argv)
        if argv[1:3] == ["pip", "compile"]:
            dst = Path(argv[argv.index("-o") + 1])
            dst.write_text("".join(f"{line} \\\n    --hash=sha256:{'a' * 64}\n"
                                   for line in ("numpy==2.2.6", "torch==2.8.0+cu128", "triton==3.6.0")),
                           encoding="utf-8")
            return subprocess.CompletedProcess(argv, 0, "", "")
        raise AssertionError(argv)

    with pytest.raises(env_mod.EnvError, match="not the frozen set"):
        env_mod.compile_lock("beat-this", pins, [], tmp_path / "beat-this.linux.txt", flavour="linux",
                             python="3.10.11", uv_ver="0.12.17", exclude_newer="2026-11-01T00:00:00Z", runner=runner)


def test_the_other_flavours_still_take_no_addition(env_mod, tmp_path):
    """The allowance is Linux only: a CUDA compile that grows a runtime wheel is still refused."""
    def runner(argv):
        argv = [str(a) for a in argv]
        if argv[1:3] == ["pip", "compile"]:
            Path(argv[argv.index("-o") + 1]).write_text(
                "".join(f"{line} \\\n    --hash=sha256:{'a' * 64}\n" for line in ("numpy==2.2.6", "triton==3.6.0")),
                encoding="utf-8")
            return subprocess.CompletedProcess(argv, 0, "", "")
        raise AssertionError(argv)

    for flavour in ("cuda", "cpu", "macos"):
        with pytest.raises(env_mod.EnvError, match="not the frozen set"):
            env_mod.compile_lock("beat-this", {"numpy": "2.2.6"}, [], tmp_path / f"x.{flavour}.txt", flavour=flavour,
                                 python="3.10.11", uv_ver="0.12.17", exclude_newer="2026-11-01T00:00:00Z", runner=runner)


def test_linux_lock_command_line(env_mod, tmp_path, capsys):
    calls = []
    _cuda_lock(env_mod, tmp_path, _fake_uv(calls, {}))
    code = env_mod.main(["linux-lock", "beat-this", "--out-dir", str(tmp_path)],
                        runner=_fake_uv(calls, {"triton": "3.6.0"}))
    assert code == 0 and "beat-this.linux.txt" in capsys.readouterr().out
    assert env_mod.lock_pins(tmp_path / "beat-this.linux.txt")["triton"] == "3.6.0"


# --- the installers use it -----------------------------------------------------------------------------------------

@pytest.mark.parametrize("script", ["install-beat-engine.py", "install-song-engine.py", "install-scene-engine.py"])
def test_installers_pick_the_lock_through_lock_path_only(script):
    """No installer names a lock file in code, so lock_path decides on Linux too (install and the engine.json pins).
    Comments and the module docstring may name the files; string literals in code may not."""
    text = (ROOT / "scripts" / script).read_text(encoding="utf-8")
    assert "engine_env.lock_path(ENGINE, cpu_only)" in text
    assert "engine_env.lock_path(ENGINE, args.cpu_only)" in text
    tree = ast.parse(text)
    doc = tree.body[0].value if tree.body and isinstance(tree.body[0], ast.Expr) else None
    literals = [n.value for n in ast.walk(tree)
                if isinstance(n, ast.Constant) and isinstance(n.value, str) and n is not doc]
    assert not [s for s in literals if re.search(r"engine-locks|\.(cpu|macos|linux)\.txt", s)], script
