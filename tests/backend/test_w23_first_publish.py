"""w23-first item 2 (publish hygiene, BCK-205 prep): the catalog build fails on internal notes and private names.

Reference: GitHub secret scanning / gitleaks refuse a push with a match; scripts/build-catalog.py refuses a tree that
names a user folder or the Hermes cache (any case, either slash), or a word of the maintainer's hashed private list
(CONTINUO_PRIVATE_GUARD_LIST; the private words and folder names live only there). The five
workflow manifests that cited internal notes state neutral public facts and their pins (image_edit_contract.py) follow.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root

REPO = repository_root()


def _build_catalog():
    spec = importlib.util.spec_from_file_location("w23_build_catalog", REPO / "scripts" / "build-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("text", ["C:/Users/someone", "C:\\Users\\someone", "AppData/Local/hermes/cache/x",
                                  "AppData\\Local\\hermes\\cache\\x"])
def test_the_check_names_each_private_marker(tmp_path, text):
    bc = _build_catalog()
    (tmp_path / "a").mkdir()
    (tmp_path / "a" / "note.json").write_text('{"x": 1,\n "y": "' + text.replace("\\", "\\\\") + '"}', encoding="utf-8")
    found = bc.private_findings(tmp_path)
    assert len(found) == 1 and found[0].startswith("a/note.json:2: "), found
    with pytest.raises(SystemExit):
        bc.check_published(tmp_path)


def test_binary_files_and_clean_text_pass(tmp_path):
    bc = _build_catalog()
    (tmp_path / "clip.mp4").write_bytes(b"\x00\x01C:/Users/someone")
    (tmp_path / "example.md").write_text("C:/Users/artist/Documents is the neutral example user.", encoding="utf-8")
    (tmp_path / "ok.md").write_text("A song, a cut, a picture.", encoding="utf-8")
    assert bc.private_findings(tmp_path) == []
    bc.check_published(tmp_path)


def test_source_files_the_tree_publishes_are_clean():
    """The workflow manifests, the backend and the bundle's CSS strings carry no private marker (the tree's sources)."""
    bc = _build_catalog()
    found = bc.private_findings(REPO / "workflows") + bc.private_findings(REPO / "backend" / "film-suite")
    found += [f for f in bc.private_findings(REPO / "desktop" / "film-suite" / "src" / "music" / "pro")]
    assert found == [], found


@pytest.mark.parametrize("workflow, key", [("flux2-klein-9b-kv-edit-v1", "flux2-klein-9b-kv-edit-v1"),
                                           ("flux3-klein-sd-edit-v1", "flux3-klein-sd-edit-v1")])
def test_edit_manifest_pins_follow_the_rewritten_manifests(workflow, key):
    contract = (REPO / "backend" / "film-suite" / "dashboard" / "generation" / "image_edit_contract.py").read_text(encoding="utf-8")
    digest = hashlib.sha256((REPO / "workflows" / workflow / "manifest.json").read_bytes()).hexdigest()
    assert f'"capability_manifest_sha256": "{digest}"' in contract
    manifest = json.loads((REPO / "workflows" / workflow / "manifest.json").read_text(encoding="utf-8"))
    assert "RTX 5090" in manifest["measured"] and "Qwen-Image 2.1 Edit" in manifest["measured"]


def test_a_hashed_private_word_is_found_without_naming_it(tmp_path, monkeypatch):
    """The private list holds only sha256 + length + first letter; the build finds the word in the tree."""
    word = "zebra-quartz-17"  # a stand-in private word
    listed = tmp_path / "list.json"
    listed.write_text(json.dumps({"entries": [{"sha256": hashlib.sha256(word.encode()).hexdigest(), "len": len(word),
                                               "head": word[0]}]}), encoding="utf-8")
    monkeypatch.setenv("CONTINUO_PRIVATE_GUARD_LIST", str(listed))
    bc = _build_catalog()
    (tmp_path / "tree").mkdir()
    (tmp_path / "tree" / "a.txt").write_text("one\nsee ZEBRA-quartz-17 here", encoding="utf-8")
    found = bc.private_findings(tmp_path / "tree")
    assert len(found) == 1 and found[0].startswith("a.txt:2: private word "), found


def _privacy_guard():
    spec = importlib.util.spec_from_file_location("w23_privacy_guard", REPO / "checks" / "privacy-guard.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_shipped_data_carries_no_dated_or_personal_note():
    """BCK-250: the workflow manifests, the model sources, the backend's data files and the skill references the
    package ships carry no dated mention, no role next to a date, no remark attributed to a person, no German quoted
    wording and no pointer to private notes (the comment rules of checks/privacy-guard.py over shipped data)."""
    guard = _privacy_guard()
    names = [n for n in guard.tracked_files(REPO)
             if n.startswith(("workflows/", "backend/film-suite/")) and n.endswith((".json", ".md"))]
    found = [line for line in guard.scan(REPO, names) if line.rsplit(": ", 1)[-1] in guard.COMMENT_RULES]
    assert found == [], found


def test_the_package_build_stops_on_a_comment_rule_finding(tmp_path):
    """BCK-252: the package build runs the privacy guard's comment rules on the built tree, so a dated note or an
    attributed remark stops a local release build the way the build workflow's guard step does."""
    bc = _build_catalog()
    (tmp_path / "dashboard").mkdir()
    (tmp_path / "dashboard" / "a.py").write_text("x = 1\n# live 06.11. the engine failed\n", encoding="utf-8")
    with pytest.raises(SystemExit) as stopped:
        bc.check_published(tmp_path)
    assert "dashboard/a.py:2: dated-mention" in str(stopped.value)
    (tmp_path / "dashboard" / "a.py").write_text("x = 1\n# the engine failed once; retry\n", encoding="utf-8")
    bc.check_published(tmp_path)


def test_a_release_build_refuses_to_run_without_the_private_word_list(tmp_path, monkeypatch):
    """Decision 2 of the second wave: without CONTINUO_PRIVATE_GUARD_LIST the build stops and says what is missing,
    unless --no-private-list says on purpose that this build runs without it (CI, tests)."""
    bc = _build_catalog()
    monkeypatch.delenv("CONTINUO_PRIVATE_GUARD_LIST", raising=False)
    with pytest.raises(SystemExit) as stopped:
        bc.require_private_list(optional=False)
    assert "CONTINUO_PRIVATE_GUARD_LIST" in str(stopped.value) and "--no-private-list" in str(stopped.value)
    monkeypatch.setenv("CONTINUO_PRIVATE_GUARD_LIST", str(tmp_path / "missing.json"))
    with pytest.raises(SystemExit):
        bc.require_private_list(optional=False)
    bc.require_private_list(optional=True)  # on purpose: no list, no refusal
    listed = tmp_path / "list.json"
    listed.write_text(json.dumps({"entries": []}), encoding="utf-8")
    monkeypatch.setenv("CONTINUO_PRIVATE_GUARD_LIST", str(listed))
    bc.require_private_list(optional=False)
    out = tmp_path / "out"
    monkeypatch.delenv("CONTINUO_PRIVATE_GUARD_LIST")
    with pytest.raises(SystemExit) as early:  # main() refuses before any build step runs
        bc.main(["--out", str(out)])
    assert "CONTINUO_PRIVATE_GUARD_LIST" in str(early.value) and not out.exists()


def test_the_rule_is_stated_where_contributors_and_agents_read():
    """BCK-252: one sentence with its reason in AGENTS.md and CONTRIBUTING.md names the comment rule and the check."""
    agents = (REPO / "AGENTS.md").read_text(encoding="utf-8")
    contributing = (REPO / "CONTRIBUTING.md").read_text(encoding="utf-8")
    for text in (agents, contributing):
        flat = " ".join(text.split())
        assert "Comments give the reason for the code" in flat
        assert "never who said what or when" in flat and "private" in flat and "checks/privacy-guard.py" in flat
    assert agents.count("## Design (read before any UI change)") == 1


def test_a_word_marked_for_review_is_reported_and_never_stops_the_build(tmp_path, monkeypatch, capsys):
    """The private list marks a name that is a public brand fact or not yet decided with ``review``: the build reports
    the place by hash, as the maintainer's own guard does, and stops only on a word without that mark."""
    plain, marked = "zebra-quartz-17", "heron-mark"

    def entry(word, **more):
        return {"sha256": hashlib.sha256(word.encode()).hexdigest(), "len": len(word), "head": word[0], **more}

    listed = tmp_path / "list.json"
    listed.write_text(json.dumps({"entries": [entry(plain), entry(marked, review=True)]}), encoding="utf-8")
    monkeypatch.setenv("CONTINUO_PRIVATE_GUARD_LIST", str(listed))
    bc = _build_catalog()
    tree = tmp_path / "tree"
    tree.mkdir()
    (tree / "a.txt").write_text("one\nthe Heron-Mark on every page\n", encoding="utf-8")
    assert bc.private_findings(tree) == []
    bc.check_published(tree)
    told = capsys.readouterr().err
    assert "a.txt:2: review word " + hashlib.sha256(marked.encode()).hexdigest()[:12] in told, told
    assert marked not in told.lower()
    (tree / "b.txt").write_text("see zebra-quartz-17\n", encoding="utf-8")
    with pytest.raises(SystemExit) as stopped:
        bc.check_published(tree)
    assert "b.txt:1: private word " in str(stopped.value) and "review word" not in str(stopped.value)
