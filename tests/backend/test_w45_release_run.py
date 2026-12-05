"""w45 lanes s3/s5 (BCK-240): the pure parts of the release run - selection, the job cap, the shared-engine queue rule,
the refusal-cause rule, the resume ledger, the verdict and the table; s5: job order by model family and dependency,
the jobs a selection needs, the music/voice rule after a kill (engine state by prompt id), the summary stated before
sending and the rows --allow-uncovered excuses. No network: the fake-engine runs are script-level
proofs (scripts/release_run_fake_engine.py, run by hand), never part of the suite.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def lib():
    spec = importlib.util.spec_from_file_location("w45_release_run_lib", ROOT / "scripts" / "release_run_lib.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses resolve their module by name while the class is built
    try:
        spec.loader.exec_module(module)
        yield module
    finally:
        sys.modules.pop(spec.name, None)


def _targets(lib):
    return [lib.Target("anima-turbo-create-v1", "image", "image_workflow"), lib.Target("minimax-h3-t2v", "video", "video"),
            lib.Target("sa3-small-music-v1", "audio", "music"), lib.Target("omnivoice-clone-v1", "audio", "voice", job=False, no_job="clip")]


def test_phases_parse_and_unknown_phase_is_named(lib):
    assert lib.parse_phases(None) == ("A", "B", "C")
    assert lib.parse_phases("C,a") == ("A", "C")
    assert lib.parse_phases("BC") == ("B", "C")
    with pytest.raises(ValueError, match="unknown phase D"):
        lib.parse_phases("A,D")


def test_selection_by_id_and_kind_and_unknown_id_is_named(lib):
    targets = _targets(lib)
    assert [t.id for t in lib.select(targets, "minimax-h3-t2v,sa3-small-music-v1")] == ["minimax-h3-t2v", "sa3-small-music-v1"]
    assert [t.id for t in lib.select(targets, None, "audio")] == ["sa3-small-music-v1", "omnivoice-clone-v1"]
    with pytest.raises(ValueError, match="unknown target nope"):
        lib.select(targets, "anima-turbo-create-v1,nope")
    with pytest.raises(ValueError, match="unknown kind text"):
        lib.select(targets, None, "text")
    # exact ids only: a prefix selects nothing silently
    with pytest.raises(ValueError):
        lib.select(targets, "anima")


def test_paid_and_subscription_targets_are_never_in_the_run(lib):
    assert lib.is_paid({"billing": "subscription", "provider_id": "openai-codex"})
    assert lib.is_paid({"provider_id": "gmi-cloud"})
    assert not lib.is_paid({"provider_id": "comfyui-local"})


def test_queue_rule_waits_above_three_pending_and_on_an_unreadable_queue(lib):
    assert lib.may_submit({"queue_running": [[1]], "queue_pending": [[2], [3], [4]]})[0] is True
    ok, why = lib.may_submit({"queue_running": [], "queue_pending": [[n] for n in range(5)]})
    assert ok is False and "5 jobs pending" in why
    assert lib.may_submit(None)[0] is False
    assert lib.may_submit({"queue_pending": "x"})[0] is False
    assert lib.may_submit({"queue_pending": [[1], [2]]}, max_pending=1)[0] is False


def test_a_refusal_without_cause_is_its_own_kind(lib):
    silent = {"error": {"code": "image_target_not_ready", "message": "Required files, nodes or controls are unavailable"}}
    assert lib.refusal_kind(silent) == lib.REFUSED_NO_CAUSE
    assert lib.refusal_kind(json.dumps({"ok": False, "data": silent})) == lib.REFUSED_NO_CAUSE
    named = {"state": "missing", "schema_mismatches": ["ResolutionSelector.megapixels"]}
    assert lib.refusal_kind(named) == lib.REFUSED
    assert lib.refusal_kind({"error": {"code": "invalid_image_request", "reason": "prompt must be a JSON object"}}) == lib.REFUSED
    assert lib.refusal_kind({"ok": False, "data": {"health": {"ready": False, "reasons": ["Model file x is missing"]}}}) == lib.REFUSED
    assert lib.refusal_kind({"schema_mismatches": [], "reason": "  "}) == lib.REFUSED_NO_CAUSE
    assert lib.refusal_kind("not json") == lib.REFUSED_NO_CAUSE
    # a fixed sentence that every refusal of its kind gets names nothing
    assert lib.refusal_kind({"error": "Generation submission failed: Generation request is invalid", "reason_code": "invalid_request",
                             "reason_text": "Some settings are missing or not valid"}) == lib.REFUSED_NO_CAUSE
    assert lib.refusal_kind({"reason_code": "payload_invalid", "reason_text": "args are missing: steps"}) == lib.REFUSED
    # a job row's own failure code with its sentence names the cause; a generic code does not
    assert lib.refusal_kind({"state": "failed", "code": "take_interrupted", "error": "The take was stopped"}) == lib.REFUSED
    assert lib.refusal_kind({"state": "failed", "code": "invalid_request", "error": "x"}) == lib.REFUSED_NO_CAUSE


def test_job_cap_is_hard_and_defaults_to_nothing(lib):
    cap = lib.JobCap(0)
    assert cap.take() is False
    cap = lib.JobCap(2)
    assert [cap.take(), cap.take(), cap.take()] == [True, True, False]
    assert cap.used == 2
    with pytest.raises(ValueError):
        lib.JobCap(-1)


def test_ledger_resumes_by_the_same_ids_and_never_twice(lib, tmp_path):
    path = tmp_path / "ledger.json"
    ledger = lib.Ledger(path)
    ids = {"operation_id": "imgop_" + "a" * 32}
    ledger.put("B", "anima-turbo-create-v1", intent=True, ids=ids)
    # a killed run: intent on disk, no result
    again = lib.Ledger(path)
    assert again.resumable("B", "anima-turbo-create-v1") is True
    assert again.get("B", "anima-turbo-create-v1")["ids"] == ids
    assert again.finished("B", "anima-turbo-create-v1") is False
    again.put("B", "anima-turbo-create-v1", result={"ok": True})
    third = lib.Ledger(path)
    assert third.resumable("B", "anima-turbo-create-v1") is False and third.finished("B", "anima-turbo-create-v1") is True
    assert third.resumable("C", "anima-turbo-create-v1") is False
    path.write_text(json.dumps({"schema": "other", "rows": {}}), encoding="utf-8")
    with pytest.raises(ValueError):
        lib.Ledger(path)


def test_verdict_is_zero_only_when_every_selected_phase_came_back(lib):
    ok = {"ok": True}
    rows = [{"target": "a", "job": True, "A": ok, "B": ok, "C": ok},
            {"target": "b", "job": True, "A": ok, "B": ok, "C": {"ok": False, "kind": lib.REFUSED_NO_CAUSE}}]
    assert lib.verdict(rows[:1], "ABC") == (0, [])
    code, failures = lib.verdict(rows, "ABC")
    assert code == 1 and failures == [f"b phase C: {lib.REFUSED_NO_CAUSE}"]
    # A selected phase that never ran for a target is a failure, not a pass
    assert lib.verdict([{"target": "c", "job": True, "A": ok}], "AB")[0] == 1
    # only the selected phases count
    assert lib.verdict([{"target": "d", "job": True, "A": ok, "C": {"ok": False}}], "A") == (0, [])
    # a target the run has no job for fails B/C unless the caller allows it explicitly; A still counts for it
    uncovered = [{"target": "e", "job": False, "no_job": "needs a clip", "A": ok}]
    assert lib.verdict(uncovered, "AB")[0] == 1
    assert lib.verdict(uncovered, "AB", allow_uncovered=True) == (0, [])
    assert lib.verdict([{"target": "e", "job": False, "A": {"ok": False, "kind": "not_ready"}}], "AB", allow_uncovered=True)[0] == 1


def test_table_has_one_row_per_target_with_the_engine_version(lib):
    rows = [{"target": "anima-turbo-create-v1", "kind": "image", "job": True,
             "A": {"ok": False, "kind": "not_ready", "reason": "schema_mismatches: ResolutionSelector.megapixels"}},
            {"target": "minimax-h3-t2v", "kind": "video", "job": True, "A": {"ok": True},
             "B": {"ok": True, "seconds": 12.34}, "C": {"ok": False, "kind": "refusal_without_cause", "reason": "x|y"}}]
    text = lib.table(rows, ("A", "B", "C"), "0.45.0")
    lines = text.strip().splitlines()
    assert lines[0] == "| target | kind | ready on engine 0.45.0 | page job | agent job | seconds | reason |"
    assert len(lines) == 4
    assert lines[2].startswith("| anima-turbo-create-v1 | image | not_ready | missing | missing |")
    assert "ResolutionSelector.megapixels" in lines[2]
    assert "| ready | ok | refusal_without_cause | 12.3 |" in lines[3] and "x/y" in lines[3]


def test_smallest_job_controls(lib):
    controls = [{"id": "seed", "min": 0, "max": 100}, {"id": "megapixels", "kind": "number", "min": 0.25, "max": 4},
                {"id": "steps", "default": 4, "min": 1}, {"id": "duration_seconds", "min": 4, "max": 15},
                {"id": "length", "options": [8, 4, 16]}]
    assert lib.smallest_controls(controls, 4242) == {"seed": 100, "megapixels": 0.25, "duration_seconds": 4, "length": 4}


def _t(lib, tid, kind="image", group=None, needs=()):
    return lib.Target(tid, kind, "x", extra={"group": group or tid, **({"needs": list(needs)} if needs else {})})


def test_jobs_of_one_model_family_run_back_to_back_and_after_what_they_continue(lib):
    targets = [_t(lib, "krea-create", group="krea"), _t(lib, "flux-create", group="flux"), _t(lib, "krea-edit", group="krea"),
               _t(lib, "extend", "video", group="h3-ref", needs=["t2v"]), _t(lib, "t2v", "video", group="h3-fl"),
               _t(lib, "bridge", "video", group="h3-ref", needs=["t2v", "extend"]), _t(lib, "flux-edit", group="flux"),
               _t(lib, "kroma-edit", group="kroma")]
    ordered = [t.id for t in lib.order(targets)]
    assert ordered[:5] == ["krea-create", "krea-edit", "flux-create", "flux-edit", "kroma-edit"]  # every image family first
    assert ordered.index("t2v") < ordered.index("extend") < ordered.index("bridge")
    assert sorted(ordered) == sorted(t.id for t in targets)  # nothing lost, nothing doubled
    groups = [next(t for t in targets if t.id == i).extra["group"] for i in ordered]
    assert sum(1 for a, b in zip(groups, groups[1:]) if a != b) == 4  # one swap per family


def test_a_selection_brings_the_jobs_it_continues_and_says_so(lib):
    pool = [_t(lib, "t2v", "video"), _t(lib, "extend", "video", needs=["t2v"]), _t(lib, "bridge", "video", needs=["t2v", "extend"]),
            _t(lib, "design", "audio"), _t(lib, "clone", "audio", needs=["design"])]
    chosen, added = lib.with_needs(pool, [pool[2]])
    assert [t.id for t in chosen] == ["t2v", "extend", "bridge"]
    assert len(added) == 2 and all("bridge" in line or "extend" in line for line in added)
    assert lib.with_needs(pool, [pool[3]]) == ([pool[3]], [])


def test_the_engine_state_of_a_stopped_music_or_voice_job_by_its_prompt_id(lib):
    queue = {"queue_running": [[1, "p-run", {}, {"client_id": "filmsuite-image-preview"}, []]],
             "queue_pending": [[2, "p-wait", {}, {"client_id": "filmsuite-image-preview"}, []], [3, "x", {}, {"client_id": "someone-else"}, []]]}
    assert lib.queue_clients(queue) == {"p-run": "filmsuite-image-preview", "p-wait": "filmsuite-image-preview", "x": "someone-else"}
    assert lib.engine_job_state(["p-run"], queue, {})["state"] == "running"
    assert lib.engine_job_state(["p-wait"], queue, {})["state"] == "pending"
    done = {"p-old": {"status": {"status_str": "success", "completed": True}}}
    assert lib.engine_job_state(["p-old"], queue, done)["state"] == "finished"
    assert lib.engine_job_state(["p-bad"], queue, {"p-bad": {"status": {"status_str": "error"}}})["state"] == "failed"
    assert lib.engine_job_state(["p-lost"], {"queue_running": [], "queue_pending": []}, {})["state"] == "gone"
    unknown = lib.engine_job_state([], queue, {})
    assert unknown["state"] == "unknown" and unknown["product_jobs_queued"] == ["p-run", "p-wait"]


def test_a_stopped_music_or_voice_job_is_sent_again_only_when_the_first_cannot_be_on_the_engine(lib):
    for state in ("running", "pending"):
        assert lib.may_send_again({"state": state, "prompt_ids": ["p"]}) is False
    for state in ("finished", "failed", "gone"):
        assert lib.may_send_again({"state": state, "prompt_ids": ["p"]}) is True
    assert lib.may_send_again({"state": "unknown", "prompt_ids": [], "product_jobs_queued": ["p"]}) is False
    # w45-s18 item 3: no recorded prompt id is never "safe": the first job may still be on the engine (fail closed)
    assert lib.may_send_again({"state": "unknown", "prompt_ids": [], "product_jobs_queued": []}) is False
    assert "p-run" in lib.engine_state_sentence({"state": "running", "prompt_ids": ["p-run"]})
    assert "no engine prompt id was recorded" in lib.engine_state_sentence({"state": "unknown", "product_jobs_queued": ["a"]})


def test_the_summary_before_sending_counts_jobs_per_kind_uploads_and_models(lib):
    targets = [_t(lib, "edit"), _t(lib, "t2v", "video"), _t(lib, "voice", "audio"),
               lib.Target("later", "image", "x", job=False, no_job="a future target")]
    plans = {"edit": {"uploads": 1, "models": ["a.safetensors"]}, "t2v": {"uploads": 0, "models": ["h3.safetensors"]},
             "voice": {"uploads": 1, "models": []}}
    doc = lib.summary(targets, ("A", "B", "C"), plans)
    assert doc["jobs"] == {"image": 2, "video": 2, "audio": 2} and doc["jobs_total"] == 6 and doc["uploads"] == 4
    assert doc["models"] == {"edit": ["a.safetensors"], "t2v": ["h3.safetensors"], "voice": []}
    lines = lib.summary_lines(doc)
    assert lines[0] == "JOBS 6 in phases BC: image 2, video 2, audio 2; uploads 4"
    assert "MODELS voice: none named in its graph" in lines
    assert lib.summary(targets, ("A",), plans)["jobs_total"] == 0


def test_the_table_names_the_rows_allow_uncovered_excused(lib):
    rows = [{"target": "covered", "kind": "image", "job": True, "B": {"ok": True, "seconds": 1.0}},
            {"target": "future", "kind": "image", "job": False, "no_job": "needs a thing", "excused": True}]
    assert lib.excused(rows, "B", True) == ["future"]
    assert lib.excused(rows, "B", False) == [] and lib.excused(rows, "A", True) == []
    line = lib.table(rows, ("B",), "0.45.0").splitlines()[3]
    assert line.startswith("| future | image | - | excused | - |") and "no job, excused by --allow-uncovered: needs a thing" in line
    rows[1]["excused"] = False
    assert "| no job |" in lib.table(rows, ("B",), "0.45.0").splitlines()[3]
    # the mechanism stays for a future target: without the flag the row fails, with it the verdict passes
    assert lib.verdict(rows, "B")[0] == 1 and lib.verdict(rows, "B", allow_uncovered=True) == (0, [])
