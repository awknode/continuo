"""Lane p5d-med item 1 (CUT-079, REV-55): clips stay online when a project moves to another home.

The private footage index (file:<sha256> -> path) lives in the backend's per-machine state. A
project folder copied into another home (or moved) arrives with no index entry, so on install 104
every clip read offline ``not_found`` although the file with that sha256 sits in an approved
folder. ``locate`` now relinks inside the project's approved roots by content: same name first,
then same size, hashing only candidates (each file hashed once, cached by path + size + mtime);
the found file goes back into the index, so the next read is an index hit. ``changed`` and
``outside_roots`` stay as they are; a file with the same name but other bytes stays offline.
"""
from __future__ import annotations

import os
import shutil

import pytest

from tests.backend.test_timeline_footage import FFMPEG, FFPROBE, _ff, add, api, apply_append, env, footage_files  # noqa: F401

pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


def _sound(env):
    path = env.folder / "line one.wav"
    if not path.is_file():
        _ff("-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=1", "-c:a", "pcm_s16le", str(path))
    return path


def _cut(env):
    """Two clips on V1 and one sound on A1, added in the first home."""
    added = {f["name"]: f for f in add(env, "r48", "r2997")["footage"]}
    apply_append(env, added["r48.mp4"]["ref"], "a")
    apply_append(env, added["r2997.mp4"]["ref"], "b")
    revision = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"]
    sound = env.call("continuo_timeline_audio_add", project_ref=env.ref, paths=[str(_sound(env))],
                     place={"expected_revision": revision, "role": "dialogue", "at_frame": 0})
    assert sound["ok"] and not sound["data"].get("errors"), sound
    return [added["r48.mp4"]["ref"], added["r2997.mp4"]["ref"], sound["data"]["audio"][0]["ref"]]


def _reasons(env):
    read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]
    return {s["ref"]: (s["status"], s.get("reason")) for s in read["sources"]}


def _new_home(env, monkeypatch, name):
    monkeypatch.setenv("LOCALAPPDATA", str(env.tmp / name))


def test_a_project_in_a_new_home_reads_every_clip_and_sound_online_with_the_same_ref(env, monkeypatch):
    refs = _cut(env)
    assert all(v == ("online", None) for v in _reasons(env).values())
    _new_home(env, monkeypatch, "la-second-home")  # a fresh private index: nothing was ever added here
    assert _reasons(env) == {ref: ("online", None) for ref in refs}
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    assert [i["source"]["ref"] for t in read["state"]["timelines"][0]["tracks"] for i in t.get("items", [])] == refs


def test_a_project_folder_copied_elsewhere_relinks_inside_its_new_approved_folder(env, monkeypatch):
    refs = _cut(env)
    copy = env.tmp / "copied footage"
    shutil.copytree(env.folder, copy)
    manifest = env.store.read_project(env.directory)
    env.store.write_metadata(env.directory, project_id=env.ref["project_id"], expected_revision=manifest["revision"],
                             name=manifest["name"], approved_roots=[str(copy)])
    _new_home(env, monkeypatch, "la-copied")
    assert _reasons(env) == {ref: ("online", None) for ref in refs}


def test_a_file_renamed_inside_the_folder_is_found_by_its_bytes(env):
    refs = _cut(env)
    renamed = env.files["r2997"].with_name("renamed 2997.mp4")
    os.replace(env.files["r2997"], renamed)
    try:
        assert _reasons(env)[refs[1]] == ("online", None)
    finally:
        os.replace(renamed, env.files["r2997"])


def test_same_name_other_bytes_stays_offline_and_changed_stays_changed(env, monkeypatch):
    refs = _cut(env)
    original = env.files["r48"].read_bytes()
    _new_home(env, monkeypatch, "la-other-bytes")
    env.files["r48"].write_bytes(original[:-16] + b"\0" * 16)
    try:
        assert _reasons(env)[refs[0]] == ("offline", "not_found")
        monkeypatch.setenv("LOCALAPPDATA", str(env.tmp / "la"))  # the first home knows the path: other bytes = changed
        assert _reasons(env)[refs[0]] == ("offline", "changed")
    finally:
        env.files["r48"].write_bytes(original)


def test_relink_hashes_each_candidate_once_and_the_next_read_is_an_index_hit(env):
    footage = env.api._timeline_module("footage")
    calls = []
    first = footage.FootageIndex(env.tmp / "first.json", env.ref["project_id"],
                                 probe=lambda p: footage.probe_footage(p, ffprobe=FFPROBE))
    ref = first.add(env.files["r48"])["ref"]
    fresh = footage.FootageIndex(env.tmp / "fresh.json", env.ref["project_id"],
                                 probe=lambda p: footage.probe_footage(p, ffprobe=FFPROBE),
                                 hasher=lambda p: calls.append(p) or footage.sha256_file(p))
    path, facts = fresh.locate(ref, [str(env.folder)])
    assert path == env.files["r48"] and facts["frames"] == 96
    hashed = len(calls)
    assert 1 <= hashed <= len([p for p in env.folder.iterdir() if p.is_file()])
    fresh.locate(ref, [str(env.folder)])
    assert len(calls) == hashed  # an index hit: no walk, no hash
    unknown = "file:" + "0" * 64
    with pytest.raises(footage.FootageError) as missing:
        fresh.locate(unknown, [str(env.folder)])
    assert missing.value.code == "not_found"
    after_miss = len(calls)
    with pytest.raises(footage.FootageError):
        fresh.locate(unknown, [str(env.folder)])
    assert len(calls) == after_miss  # every candidate's hash is cached by path + size + mtime
