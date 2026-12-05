"""w45-s18 (cold review s1-s4 High 1/2, s5-s9 High 2): the release check must not pass what it did not check.

Item 1: a wired target whose live readiness says unavailable stays as a FAILING row; a failed catalog read and an
empty/malformed discovery fail the run; a wired target family missing from the inventory fails the run.
No network, no engine: the run's pure parts and its discovery with a fake product.
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"


@pytest.fixture(scope="module")
def run_mods():
    saved_path = list(sys.path)
    sys.path.insert(0, str(SCRIPTS))
    names = ("release_run_lib", "release_run_product", "release_run_jobs", "release_run")
    before = {n: sys.modules.get(n) for n in names}
    import release_run  # noqa: F401 - loads lib, product and jobs beside it
    mods = {n: sys.modules[n] for n in names}
    yield mods
    for n, m in before.items():
        if m is None:
            sys.modules.pop(n, None)
        else:
            sys.modules[n] = m
    sys.path[:] = saved_path  # release_run.py puts scripts/ on the path itself at import


def _caps(available: bool):
    op = {"target_id": "flux3-klein-sd-edit-v1", "method": "inpaint", "available": available}
    if not available:
        op["reason"] = "the engine has no node FluxKontextInpaint"
    return {"families": [{"family": "flux3-klein", "variant": "edit-distilled", "label": "FLUX.3 Klein",
                          "operations": {"fill": op}}]}


class _Api:
    def _image_workflow_module(self):
        class M:
            @staticmethod
            def entries():
                return {}
        return M


def _catalogs(edit_available=True):
    return {"models": {"families": []}, "generation": {"providers": []}, "voice": {"targets": []},
            "music": {"targets": []}, "edit_caps": _caps(edit_available)}


def test_an_unavailable_edit_target_stays_in_the_inventory_as_a_failing_row(run_mods, tmp_path):
    product, lib = run_mods["release_run_product"], run_mods["release_run_lib"]
    pool = product.discover(_Api(), tmp_path, _catalogs(edit_available=False))
    ids = [t.id for t in pool]
    assert ids == ["flux3-klein-sd-edit-v1"]
    product.API = None  # no single readiness function: the run's own answer for an area edit
    cell = asyncio.run(product.readiness(None, pool[0], _catalogs(edit_available=False)))
    assert cell["ok"] is False and cell["kind"] == lib.NOT_READY
    assert "FluxKontextInpaint" in cell["reason"]
    row = {"target": pool[0].id, "job": True, "A": cell}
    code, failures = lib.verdict([row], "A")
    assert code == 1 and failures


class _Page:
    def __init__(self, answers):
        self.answers = answers

    async def step(self, tool, args):
        return self.answers.get(tool, (True, 200, {"targets": [], "families": [], "providers": []}))


@pytest.mark.parametrize("answer", [(False, 503, {"error": {"code": "unavailable"}}), (True, 200, ["not", "a", "dict"]),
                                    (True, 200, None)])
def test_a_failed_or_malformed_catalog_read_fails_the_run(run_mods, answer):
    release_run, lib = run_mods["release_run"], run_mods["release_run_lib"]
    page = _Page({"continuo_voice_targets": answer})
    with pytest.raises(lib.InventoryError, match="continuo_voice_targets"):
        asyncio.run(release_run._catalogs(page))


def test_a_missing_wired_target_family_or_an_empty_discovery_fails_the_run(run_mods):
    lib = run_mods["release_run_lib"]
    full = [lib.Target(f"t-{s}", k, s) for k, s in (("image", "image_workflow"), ("image", "image_producer"),
                                                     ("image", "image_edit"), ("video", "video"), ("audio", "voice"),
                                                     ("audio", "music"))]
    assert lib.inventory_failures(full) == []
    missing = lib.inventory_failures([t for t in full if t.surface != "voice"])
    assert len(missing) == 1 and "voice" in missing[0]
    assert lib.inventory_failures([]) and all("missing" in f or "empty" in f for f in lib.inventory_failures([]))


# ------------------------------------------------------------------ item 2: results bound to engine, version and tree
_BIND = {"engine": "http://127.0.0.1:8188", "comfyui_version": "0.45.0", "commit": "a" * 40, "dirty": False, "tree_hash": None}


@pytest.mark.parametrize("change", [{"engine": "http://127.0.0.1:8189"}, {"comfyui_version": "0.46.0"},
                                    {"commit": "b" * 40}, {"dirty": True, "tree_hash": "c" * 64}])
def test_a_stored_result_of_another_engine_version_commit_or_tree_is_never_reused(run_mods, tmp_path, change):
    lib = run_mods["release_run_lib"]
    path = tmp_path / "ledger.json"
    first = lib.Ledger(path, binding=dict(_BIND))
    first.put("B", "anima-turbo-create-v1", intent=True, ids={"operation_id": "imgop_x"})
    first.put("B", "sa3-small-music-v1", intent=True, ids={"request_id": "rr1"})
    first.put("B", "anima-turbo-create-v1", result={"ok": True, "kind": "ok"})
    same = lib.Ledger(path, binding=dict(_BIND))
    assert same.finished("B", "anima-turbo-create-v1") is True and same.resumable("B", "sa3-small-music-v1") is True
    other = lib.Ledger(path, binding={**_BIND, **change})
    assert other.finished("B", "anima-turbo-create-v1") is False
    assert other.resumable("B", "sa3-small-music-v1") is False
    cell = other.current("B", "anima-turbo-create-v1")
    assert cell["ok"] is False and cell["kind"] == lib.STALE and "stale, rerun" in cell["reason"]
    assert lib.verdict([{"target": "anima-turbo-create-v1", "job": True, "B": cell}], "B")[0] == 1


def test_an_unbound_stored_result_of_an_older_run_is_stale(run_mods, tmp_path):
    lib = run_mods["release_run_lib"]
    path = tmp_path / "ledger.json"
    lib.Ledger(path).put("C", "yue2-song-v1", result={"ok": True})  # no binding: written before w45-s18
    again = lib.Ledger(path, binding=dict(_BIND))
    assert again.finished("C", "yue2-song-v1") is False and again.current("C", "yue2-song-v1")["kind"] == lib.STALE


def test_the_plugin_identity_names_a_dirty_tree(run_mods, tmp_path):
    import subprocess
    release_run = run_mods["release_run"]
    git = lambda *a: subprocess.run(["git", "-C", str(tmp_path), *a], capture_output=True, text=True, check=True)  # noqa: E731
    git("init", "-q")
    (tmp_path / "plugin.yaml").write_text("version: 9.9.9\n", encoding="utf-8")
    git("add", "plugin.yaml")
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x")
    clean = release_run._plugin_identity(tmp_path)
    assert clean["dirty"] is False and clean["commit"] and clean["version"] == "9.9.9"
    (tmp_path / "plugin.yaml").write_text("version: 9.9.9\n# edited\n", encoding="utf-8")
    dirty = release_run._plugin_identity(tmp_path)
    assert dirty["dirty"] is True and dirty["commit"] == clean["commit"] and dirty["tree_hash"]
    (tmp_path / "plugin.yaml").write_text("version: 9.9.9\n# edited twice\n", encoding="utf-8")
    assert release_run._plugin_identity(tmp_path)["tree_hash"] != dirty["tree_hash"]


def test_non_git_trees_are_content_bound(run_mods, tmp_path):
    run = run_mods["release_run"]
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir(); b.mkdir()
    for tree in (a, b):
        (tree / "plugin.yaml").write_text("version: 1.1.2\n")
    (a / "different.py").write_text("one")
    (b / "different.py").write_text("two")
    first = run._plugin_identity(a)
    assert first == run._plugin_identity(a)
    assert first["tree_hash"] and first != run._plugin_identity(b)
    lib = run_mods["release_run_lib"]
    def binding(identity):
        return {**_BIND, **{k: identity[k] for k in ("commit", "dirty", "tree_hash")}}
    path = tmp_path / "ledger.json"
    lib.Ledger(path, binding(first)).put("B", "x", result={"ok": True})
    assert lib.Ledger(path, binding(run._plugin_identity(a))).finished("B", "x")
    assert not lib.Ledger(path, binding(run._plugin_identity(b))).finished("B", "x")
    (a / "__pycache__").mkdir()
    (a / "__pycache__" / "x.pyc").write_bytes(b"ignored")
    assert first == run._plugin_identity(a)


@pytest.mark.parametrize("part", [{"comfyui_version": None}, {"comfyui_version": "unknown"},
                                  {"commit": None, "dirty": None, "tree_hash": None}])
def test_unknown_identity_is_not_reusable(run_mods, tmp_path, part):
    lib = run_mods["release_run_lib"]
    binding = {**_BIND, **part}
    path = tmp_path / "ledger.json"
    lib.Ledger(path, binding).put("B", "x", result={"ok": True})
    assert not lib.Ledger(path, binding).finished("B", "x")


def test_failing_git_command_cannot_produce_reusable_identity(run_mods, tmp_path, monkeypatch):
    import subprocess
    run, lib = run_mods["release_run"], run_mods["release_run_lib"]
    def fail(*args, **kwargs):
        return subprocess.CompletedProcess(args[0], 1, b"", b"permission denied")
    monkeypatch.setattr(run.subprocess, "run", fail)
    identity = run._plugin_identity(tmp_path)
    binding = {**_BIND, **{key: identity.get(key) for key in ("commit", "dirty", "tree_hash")}}
    ledger = lib.Ledger(tmp_path / "ledger.json", binding)
    ledger.put("B", "x", result={"ok": True})
    assert not ledger.finished("B", "x")


@pytest.mark.parametrize("failing_command", ["diff", "ls-files"])
def test_git_subcommand_failure_is_not_reusable(run_mods, tmp_path, monkeypatch, failing_command):
    import subprocess
    run, lib = run_mods["release_run"], run_mods["release_run_lib"]
    def git(args, **kwargs):
        cmd = args[3]
        data = {"status": b" M x", "diff": b"diff", "ls-files": b""}.get(cmd, b"")
        return subprocess.CompletedProcess(args, int(cmd == failing_command), data, b"")
    monkeypatch.setattr(run.subprocess, "run", git)
    state = run._tree_state(tmp_path)
    binding = {**_BIND, **state}
    ledger = lib.Ledger(tmp_path / "ledger.json", binding)
    ledger.put("B", "x", result={"ok": True})
    assert not ledger.finished("B", "x")


# ------------------------------------------------------------------ item 3: resume never resends while the first may run
def test_crash_window_no_prompt_id_persisted_is_never_sent_again(run_mods, tmp_path):
    lib, jobs = run_mods["release_run_lib"], run_mods["release_run_jobs"]
    ledger = lib.Ledger(tmp_path / "ledger.json", binding=dict(_BIND))
    ledger.put("B", "yue2-song-v1", intent=True, ids={"request_id": "rr1"})  # killed before the poll saw a prompt id
    ids = (ledger.get("B", "yue2-song-v1") or {}).get("ids") or {}
    empty = {"queue_running": [], "queue_pending": []}

    async def get(path):
        return empty if path == "/queue" else {}
    state = asyncio.run(jobs.engine_state(get, list(ids.get("engine_prompt_ids") or [])))
    assert state["state"] == "unknown" and lib.may_send_again(state) is False


@pytest.mark.parametrize("queue", [None, {}, {"queue_running": "x", "queue_pending": []}, {"queue_running": [[1]], "queue_pending": []},
                                   {"queue_running": [], "queue_pending": [[2, None, {}, {}]]}])
def test_an_unreadable_malformed_or_partial_queue_fails_closed(run_mods, queue):
    lib = run_mods["release_run_lib"]
    state = lib.engine_job_state(["p1"], queue, {})
    assert state["state"] == "unknown" and lib.may_send_again(state) is False


def test_an_unreadable_history_fails_closed(run_mods):
    lib, jobs = run_mods["release_run_lib"], run_mods["release_run_jobs"]

    async def get(path):
        if path == "/queue":
            return {"queue_running": [], "queue_pending": []}
        raise OSError("engine went away")
    state = asyncio.run(jobs.engine_state(get, ["p1"]))
    assert lib.may_send_again(state) is False


def test_every_recorded_stage_must_be_terminal_before_a_resend(run_mods):
    lib = run_mods["release_run_lib"]
    empty = {"queue_running": [], "queue_pending": []}
    done = {"status": {"status_str": "success", "completed": True}}
    partial = lib.engine_job_state(["stage1", "stage2"], empty, {"stage1": done})
    assert partial["state"] == "unknown" and lib.may_send_again(partial) is False
    no_status = lib.engine_job_state(["stage1"], empty, {"stage1": {"outputs": {}}})
    assert lib.may_send_again(no_status) is False
    both = lib.engine_job_state(["stage1", "stage2"], empty, {"stage1": done, "stage2": done})
    assert both["state"] == "finished" and lib.may_send_again(both) is True
    running = lib.engine_job_state(["stage1", "stage2"], {"queue_running": [[1, "stage2", {}, {}]], "queue_pending": []},
                                   {"stage1": done})
    assert running["state"] == "running" and lib.may_send_again(running) is False


def test_prompt_ids_are_persisted_with_the_run_correlation_at_the_submit(run_mods):
    """A second product-client prompt appearing while this job runs is recorded too (all must be terminal), and the
    snapshot before the submit is in the ledger with the job's request id before the submit returns."""
    product, jobs = run_mods["release_run_product"], run_mods["release_run_jobs"]
    notes = []
    queue = {"queue_running": [], "queue_pending": []}

    async def get(path):
        return queue if path == "/queue" else {}
    ids = {"request_id": "rr-run-1"}
    ctx = product.Context(None, {"project_id": "p"}, Path("."), ids, None, 1, "ffprobe", engine_get=get,
                          note=lambda: notes.append(json.loads(json.dumps(ids))))
    asyncio.run(jobs._before_submit(ctx))
    assert notes and notes[-1]["submission"]["request_id"] == "rr-run-1" and "engine_before" in notes[-1]["submission"]
    queue["queue_running"] = [[1, "mine", {}, {"client_id": "filmsuite-image-preview"}], [2, "other", {}, {"client_id": "filmsuite-image-preview"}]]
    asyncio.run(jobs._watch(ctx))
    assert ids["engine_prompt_ids"] == ["mine", "other"] and ids["submission"]["ambiguous"] is True
