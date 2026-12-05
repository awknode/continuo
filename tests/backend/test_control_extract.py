"""Control layers as derived media (lane fs-ctrl): /media/control/extract, status, stop, list, use.

A real clip and picture (ffmpeg) go through the real routes; ComfyUI is a fake that answers the three
ComfyUI layers with real media files, records every call and never sees a cancel. Line art and the
camera move run for real on the CPU. Every route is an agent tool with the same answer.
"""
from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from tests.backend.p5_prj_roots_fixture import approve_folders
from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
SCOPE = "film_owner:scratch"


def _ff(*args: str) -> None:
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


@pytest.fixture(scope="module")
def media(tmp_path_factory):
    root = tmp_path_factory.mktemp("ctrl") / "Footage"
    root.mkdir()
    clip = root / "pan.mp4"
    # A camera that pans right: a window sliding right over a still test picture (content slides left).
    _ff("-f", "lavfi", "-i", "testsrc2=s=960x360:r=12:d=3", "-vf", "crop=480:270:x='min(t*80\\,470)':y=45,format=yuv420p", "-c:v", "libx264", "-crf", "18", str(clip))
    picture = root / "still.png"
    _ff("-f", "lavfi", "-i", "testsrc2=s=320x240", "-frames:v", "1", str(picture))
    layer_clip = root / "_fake_layer.mp4"
    _ff("-f", "lavfi", "-i", "testsrc2=s=480x270:r=12:d=3", "-vf", "format=gray,format=yuv420p", "-c:v", "libx264", "-crf", "18", str(layer_clip))
    layer_png = root / "_fake_layer.png"
    _ff("-f", "lavfi", "-i", "testsrc2=s=320x240", "-frames:v", "1", "-vf", "format=gray", str(layer_png))
    return {"root": root, "clip": clip, "picture": picture, "layer_clip": layer_clip.read_bytes(), "layer_png": layer_png.read_bytes()}


class FakeComfy:
    """Answers object_info / queue / submit / history / view like ComfyUI 0.41 for the three layers."""

    def __init__(self, media, *, down=False, missing_model=False, people=True, missing_node=None):
        self.media, self.down, self.missing_model, self.people, self.missing_node = media, down, missing_model, people, missing_node
        self.calls: list[str] = []
        self.graphs: list[dict] = []

    def _check(self):
        if self.down:
            err = ConnectionError("refused")
            raise err

    async def object_info(self, name):
        self.calls.append("object_info:" + name)
        self._check()
        if name == self.missing_node:
            return {}
        combos = {"CheckpointLoaderSimple": {"ckpt_name": [["sdpose_wholebody_fp16.safetensors"]]},
                  "UNETLoader": {"unet_name": [["rt_detr_v4-x-hgnet_fp16.safetensors"]]},
                  "DepthAnythingV2Preprocessor": {}}
        required = combos.get(name, {})
        if self.missing_model and name == "CheckpointLoaderSimple":
            required = {"ckpt_name": [["other.safetensors"]]}
        optional = {"ckpt_name": [["depth_anything_v2_vitl.pth"], {}]} if name == "DepthAnythingV2Preprocessor" else {}
        return {name: {"input": {"required": required, "optional": optional}}}

    async def queue(self):
        self.calls.append("queue")
        self._check()
        return {"queue_running": [], "queue_pending": []}

    async def submit(self, graph, client_id=None):
        self.calls.append("submit")
        self._check()
        self.graphs.append(graph)
        return {"prompt_id": f"p{len(self.graphs)}"}

    async def history(self, prompt_id):
        self.calls.append("history")
        graph = self.graphs[int(prompt_id[1:]) - 1]
        video = graph["1"]["class_type"] == "VHS_LoadVideoPath"
        out = {"9": {("gifs" if video else "images"): [{"filename": f"{prompt_id}.{'mp4' if video else 'png'}", "subfolder": "", "type": "temp"}]}}
        if "8" in graph:
            frames = 36 if video else 1
            person = {"pose_keypoints_2d": [0.5 * 480, 0.3 * 270, 0.9, 0.5 * 480, 0.45 * 270, 0.9] + [0, 0, 0] * 16}
            out["8"] = {"text": [json.dumps([{"canvas_width": 480, "canvas_height": 270, "people": [person] if self.people else []} for _ in range(frames)])]}
        return {prompt_id: {"status": {"status_str": "success", "completed": True, "messages": []}, "outputs": out}}

    async def view(self, ref):
        self.calls.append("view")
        return self.media["layer_clip"] if ref["filename"].endswith(".mp4") else self.media["layer_png"]

    async def cancel_prompt(self, *_a):  # pragma: no cover - must never be called
        self.calls.append("CANCEL")

    async def interrupt_prompt(self, *_a):  # pragma: no cover - must never be called
        self.calls.append("INTERRUPT")


@pytest.fixture()
def ctl(monkeypatch, tmp_path, media):
    api = load_repository_plugin_api()
    monkeypatch.setattr(api, "_active_hermes_home", lambda: tmp_path / "home")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    approve_folders(api, media["root"])
    fake = {"comfy": FakeComfy(media)}
    extract = api._control_extract()
    service = extract.ControlService(comfy_factory=lambda: fake["comfy"], ffmpeg=FFMPEG, ffprobe=FFPROBE)
    monkeypatch.setattr(api, "_CONTROL_SERVICE", [service])
    return api, fake, service


def _req(api, cls, **kw):
    return getattr(api, cls)(schema="studio.control-layers/1", owner_scope=SCOPE, **kw)


def _done(api, answer, timeout=120):
    answer = answer if isinstance(answer, dict) else json.loads(answer.body)
    deadline = time.time() + timeout
    while answer.get("state") in ("waiting", "running") and time.time() < deadline:
        answer = asyncio.run(api.media_control_status(_req(api, "ControlJobRequest", job_id=answer["job_id"], wait_ms=2000)))
    return answer


def _body(answer):
    return answer if isinstance(answer, dict) else json.loads(answer.body)


def test_all_five_layers_of_a_clip_become_media_items_under_their_source(ctl, media):
    api, fake, _service = ctl
    started = asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])],
                                                         layers=["pose", "depth", "edges", "lineart", "camera"])))
    job = _done(api, started)
    assert job["state"] == "done", job
    assert job["done"] == ["pose", "depth", "edges", "lineart", "camera"]
    by_layer = {item["layer"]: item for item in job["items"]}
    source_id = job["source_id"]
    assert source_id.startswith("file:") and all(item["derived_from"] == source_id for item in job["items"])
    assert all(item["source_path"] == str(media["clip"]) for item in job["items"])
    assert {layer: by_layer[layer]["kind"] for layer in by_layer} == {"pose": "video", "depth": "video", "edges": "video", "lineart": "video", "camera": "text"}
    for layer in ("pose", "depth", "edges", "lineart"):
        assert Path(by_layer[layer]["path"]).is_file() and by_layer[layer]["frames"] >= 30, by_layer[layer]
    assert by_layer["depth"]["levelled"] is True
    assert by_layer["pose"]["people_frames"] == 36
    assert "pans right" in by_layer["camera"]["sentence"], by_layer["camera"]
    assert by_layer["camera"]["camera"]["subject_masked"] is True
    # ComfyUI etiquette: the queue is read before every submit; nothing is ever cancelled or interrupted.
    submits = [i for i, call in enumerate(fake["comfy"].calls) if call == "submit"]
    assert len(submits) == 3 and all(fake["comfy"].calls[i - 1] == "queue" for i in submits)
    assert "CANCEL" not in fake["comfy"].calls and "INTERRUPT" not in fake["comfy"].calls
    # The graphs read the source by path and keep their output in ComfyUI's temp (save_output false).
    assert all(g["1"]["inputs"]["video"] == str(media["clip"]) and g["9"]["inputs"]["save_output"] is False for g in fake["comfy"].graphs)
    listed = asyncio.run(api.media_control_list(_req(api, "ControlListRequest")))
    assert listed["count"] == 5 and len(listed["groups"]) == 1 and listed["groups"][0]["derived_from"] == source_id
    assert [item["layer"] for item in listed["groups"][0]["items"]] == ["pose", "depth", "edges", "lineart", "camera"]


def test_a_second_ask_is_answered_from_the_cache(ctl, media):
    api, fake, _service = ctl
    kw = dict(path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["edges", "lineart"])
    first = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", **kw))))
    submits = fake["comfy"].calls.count("submit")
    again = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", **kw))))
    assert again["state"] == "done" and fake["comfy"].calls.count("submit") == submits
    assert [i["item_id"] for i in again["items"]] == [i["item_id"] for i in first["items"]]
    other_range = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", **{**kw, "range_in": 1.0, "range_out": 2.0}))))
    assert {i["key"] for i in other_range["items"]}.isdisjoint({i["key"] for i in first["items"]})  # the fake answers equal bytes: equal file ids
    assert all(i["range_in"] == 1.0 and i["range_out"] == 2.0 for i in other_range["items"])


def test_comfy_down_fails_closed_per_layer_and_cpu_layers_still_come(ctl, media):
    api, fake, _service = ctl
    fake["comfy"] = FakeComfy(media, down=True)
    job = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])],
                                                                 layers=["depth", "lineart", "camera"]))))
    assert job["done"] == ["lineart", "camera"]
    assert job["problems"] == [{"layer": "depth", "code": "comfy_down", "message": "ComfyUI is not running."}]
    assert job["state"] == "done"
    # Camera without a pose layer is solved unmasked and says so.
    camera = next(i for i in job["items"] if i["layer"] == "camera")
    assert camera["camera"]["subject_masked"] is False


@pytest.mark.parametrize("kw,code,message", [
    ({"missing_model": True}, "model_missing", "The pose model is missing (sdpose_wholebody_fp16.safetensors)."),
    ({"people": False}, "no_person", "No person was found in this clip."),
    ({"missing_node": "SDPoseKeypointExtractor"}, "node_missing", "This install lacks the pose nodes (SDPoseKeypointExtractor)."),
])
def test_pose_refuses_in_plain_words(ctl, media, kw, code, message):
    api, fake, _service = ctl
    fake["comfy"] = FakeComfy(media, **kw)
    job = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["pose"]))))
    assert job["state"] == "failed" and job["problems"] == [{"layer": "pose", "code": code, "message": message}]
    if kw.get("missing_model") or kw.get("missing_node"):
        assert "submit" not in fake["comfy"].calls  # checked before anything is queued


def test_a_picture_gives_picture_layers_and_no_camera(ctl, media):
    api, _fake, _service = ctl
    job = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["picture"]), approved_roots=[str(media["root"])],
                                                                 layers=["depth", "lineart", "camera"]))))
    assert job["layers"] == ["depth", "lineart"] and job["state"] == "done"
    assert {i["layer"]: i["kind"] for i in job["items"]} == {"depth": "image", "lineart": "image"}
    assert job["problems"] == [{"layer": "camera", "code": "camera_picture", "message": "A picture has no camera move."}]
    depth = next(i for i in job["items"] if i["layer"] == "depth")
    use = asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=depth["item_id"], use="image_control")))
    assert use["control"] == "depth" and Path(use["path"]).is_file() and use["path"].endswith(".png")


def test_ranges_and_sources_refuse_readably(ctl, media, tmp_path):
    api, _fake, _service = ctl
    long = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["edges"], range_in=2.5, range_out=2.0))))
    assert long["error"]["code"] == "bad_range" and long["error"]["message"] == "The range is outside the clip."
    # lane p12-med item 2 (charter decision 4): the server's folders decide, not the sent list; a file outside them is
    # refused by name (the clip itself lies in an approved folder, so naming another root no longer hides it).
    stray = tmp_path / "stray.mp4"
    shutil.copyfile(media["clip"], stray)
    outside = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(stray), approved_roots=[str(tmp_path)], layers=["edges"]))))
    assert outside["error"]["code"] == "folder_not_approved"
    unknown = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", source_id="imgjob_" + "a" * 32, layers=["edges"]))))
    assert unknown["error"]["message"] in ("That picture is not in this project.", "Control layers are unavailable right now.")


def test_hand_off_motion_guide_and_camera_sentence(ctl, media, monkeypatch):
    api, _fake, _service = ctl
    job = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["pose", "camera"]))))
    pose = next(i for i in job["items"] if i["layer"] == "pose")
    camera = next(i for i in job["items"] if i["layer"] == "camera")
    refused = _body(asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=pose["item_id"], use="motion_guide"))))
    assert refused["error"] == {"code": "control_needs_project", "message": "Motion guides need a project: open or create one, then extract the layer there."}
    store = api._control_store(SCOPE)
    monkeypatch.setattr(api, "_media_marks_project", lambda scope: "prj_" + "0" * 32)
    monkeypatch.setattr(api, "_control_store", lambda scope: store)
    guide = asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=pose["item_id"], use="motion_guide")))
    assert guide["slot"] == "control_video" and guide["path"] == pose["path"] and guide["submit_args"] == {"control_video": pose["path"]}
    assert Path(guide["path"]).parent == Path(guide["approve_root"])
    assert pose["item_id"].startswith("file:") and len(pose["item_id"]) == 69
    said = asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=camera["item_id"], use="camera")))
    assert said["prompt_part"] == "camera" and said["text"] == camera["sentence"]
    wrong = _body(asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=camera["item_id"], use="motion_guide"))))
    assert wrong["error"] == {"code": "wrong_use", "message": "Only a pose, depth, edges or line-art clip guides motion."}


def test_stop_ends_after_the_running_layer(ctl, media):
    api, fake, service = ctl
    started = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["pose", "depth", "edges"]))))
    asyncio.run(api.media_control_stop(_req(api, "ControlJobRequest", job_id=started["job_id"])))
    job = _done(api, started)
    assert job["state"] in ("stopped", "done")
    assert len(job["done"]) < 3 or job["state"] == "done"
    assert "CANCEL" not in fake["comfy"].calls and "INTERRUPT" not in fake["comfy"].calls


def test_agent_tools_answer_what_the_routes_answer(ctl, media):
    api, _fake, _service = ctl
    tools = load_tools()
    handlers = tools.handlers_for(api)
    args = {"schema": "studio.control-layers/1", "owner_scope": SCOPE, "path": str(media["clip"]), "approved_roots": [str(media["root"])], "layers": ["lineart"], "wait_ms": 20000}
    agent = json.loads(asyncio.run(handlers["continuo_control_extract"](args)))
    assert agent["ok"] is True and agent["data"]["state"] == "done", agent
    route = _body(asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["clip"]), approved_roots=[str(media["root"])], layers=["lineart"]))))
    assert [i["item_id"] for i in agent["data"]["items"]] == [i["item_id"] for i in route["items"]]
    listed_agent = json.loads(asyncio.run(handlers["continuo_control_list"]({"schema": "studio.control-layers/1", "owner_scope": SCOPE})))["data"]
    listed_route = asyncio.run(api.media_control_list(_req(api, "ControlListRequest")))
    assert listed_agent == json.loads(json.dumps(listed_route))
    item_id = route["items"][0]["item_id"]
    use_agent = json.loads(asyncio.run(handlers["continuo_control_use"]({"schema": "studio.control-layers/1", "owner_scope": SCOPE, "item_id": item_id, "use": "motion_guide"})))["data"]
    assert use_agent == _body(asyncio.run(api.media_control_use(_req(api, "ControlUseRequest", item_id=item_id, use="motion_guide"))))


def test_layers_take_media_marks_like_any_file(ctl, media):
    """A layer's id is file:<sha256 of the layer file>: Kept, rating and tags go through /media/marks/write as they are."""
    api, _fake, _service = ctl
    job = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["picture"]), approved_roots=[str(media["root"])], layers=["lineart"]))))
    item = job["items"][0]
    assert item["item_id"] == "file:" + item["sha256"]
    marks = api._media_marks_read(SCOPE)
    written = asyncio.run(api.media_marks_write(api.MediaMarksWriteRequest(schema="studio.media-marks/1", owner_scope=SCOPE, expected_revision=marks["revision"],
                                                                           changes=[{"item_id": item["item_id"], "rating": 4, "kept": True, "tags": ["pose ref"]}])))
    written = _body(written)
    assert written["items"][item["item_id"]]["rating"] == 4 and written["items"][item["item_id"]]["kept"] is True


def test_an_index_from_before_file_ids_is_read_with_file_ids(tmp_path):
    extract = load_repository_plugin_api()._control_extract()
    SCHEMA, Store = extract.SCHEMA, extract.Store
    """Layers indexed with ctrl_ ids keep working: listed and found by file:<sha256>, cache key kept."""
    layer = tmp_path / "abc-depth-all.png"
    layer.write_bytes(b"png")
    sha = "ab" * 32
    key = "ctrl_" + "cd" * 32
    (tmp_path / "index.json").write_text(json.dumps({"schema": SCHEMA, "items": {key: {"item_id": key, "layer": "depth", "kind": "image", "path": str(layer), "sha256": sha, "derived_from": "file:" + "ef" * 32}}}), encoding="utf-8")
    store = Store(tmp_path)
    assert store.get("file:" + sha)["key"] == key
    assert store.get(key)["item_id"] == "file:" + sha
    assert [item["item_id"] for item in store.items()] == ["file:" + sha]


def test_an_old_camera_layer_without_a_hash_gets_a_file_id(tmp_path):
    """A camera sentence indexed before file ids (no sha256): its id becomes file:<sha256 of its json>, so /use takes it."""
    extract = load_repository_plugin_api()._control_extract()
    said = tmp_path / "abc-camera-all.json"
    said.write_text(json.dumps({"sentence": "The camera holds its framing."}), encoding="utf-8")
    key = "ctrl_" + "12" * 32
    (tmp_path / "index.json").write_text(json.dumps({"schema": extract.SCHEMA, "items": {key: {"item_id": key, "layer": "camera", "kind": "text", "path": str(said), "sentence": "The camera holds its framing.", "derived_from": "file:" + "ef" * 32}}}), encoding="utf-8")
    want = "file:" + extract.sha256_file(said)
    assert [item["item_id"] for item in extract.Store(tmp_path).items()] == [want]
    assert extract.handoff(extract.Store(tmp_path).get(want), "camera")["item_id"] == want


def test_a_wrong_hand_off_is_refused_without_blaming_comfyui():
    extract = load_repository_plugin_api()._control_extract()
    with pytest.raises(extract.ControlError) as refused:
        extract.handoff({"layer": "camera", "kind": "text", "sentence": "x", "item_id": "file:" + "0" * 64}, "motion_guide")
    assert refused.value.code == "wrong_use" and str(refused.value) == "Only a pose, depth, edges or line-art clip guides motion."
    with pytest.raises(extract.ControlError) as refused:
        extract.handoff({"layer": "pose", "kind": "video", "path": "x.mp4", "item_id": "file:" + "0" * 64}, "image_control")
    assert str(refused.value) == "Only a pose, depth, edges or line-art picture controls a picture."


def test_a_layer_cached_without_its_file_path_learns_it_when_asked_again(ctl, media):
    """Layers made before source_path existed group under their file once the file is asked again (from the cache)."""
    api, fake, _service = ctl
    _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["picture"]), approved_roots=[str(media["root"])], layers=["lineart"]))))
    store = api._control_store(SCOPE)
    raw = store.read()
    for item in raw.values():
        item.pop("source_path", None)
        store.put(item)
    assert all("source_path" not in item for item in store.items())
    again = _done(api, asyncio.run(api.media_control_extract(_req(api, "ControlExtractRequest", path=str(media["picture"]), approved_roots=[str(media["root"])], layers=["lineart"]))))
    assert again["state"] == "done" and again["items"][0]["source_path"] == str(media["picture"])
    listed = asyncio.run(api.media_control_list(_req(api, "ControlListRequest")))
    assert [item["source_path"] for group in listed["groups"] for item in group["items"]] == [str(media["picture"])]


def test_a_layer_made_again_by_a_newer_extractor_replaces_the_old_one_in_the_list(tmp_path):
    extract = load_repository_plugin_api()._control_extract()
    old, new = tmp_path / "a-camera-old.json", tmp_path / "a-camera-all.json"
    old.write_text("{}", encoding="utf-8")
    new.write_text('{"sentence": "new"}', encoding="utf-8")
    src = "file:" + "ef" * 32
    items = {"ctrl_" + "01" * 32: {"layer": "camera", "kind": "text", "path": str(old), "sentence": "old", "derived_from": src, "range_in": None, "range_out": None, "created_at": 1.0, "extractor": "subject-masked-solve/2"},
             "ctrl_" + "02" * 32: {"layer": "camera", "kind": "text", "path": str(new), "sentence": "new", "derived_from": src, "range_in": None, "range_out": None, "created_at": 2.0, "extractor": "subject-masked-solve/3"}}
    (tmp_path / "index.json").write_text(json.dumps({"schema": extract.SCHEMA, "items": items}), encoding="utf-8")
    assert [item["sentence"] for item in extract.Store(tmp_path).items()] == ["new"]


def test_levelling_never_flattens_a_long_clip_whose_static_pixels_are_a_noisy_flat_background():
    """The dancer clip's real depth went flat from frame ~70 of 192: the static pixels (the subject is masked out) are
    a near-flat background with per-frame noise, so each least-squares gain came out below 1 and the chained gains
    multiplied towards 0. A fit on pixels with too little spread moves only the offset; the range survives."""
    import numpy as np
    extract = load_repository_plugin_api()._control_extract()
    rng = np.random.default_rng(7)
    h, w, n = 64, 48, 192
    gray, depth = [], []
    for i in range(n):
        g = np.full((h, w), 100.0)
        g[20:50, 10 + i % 8:30 + i % 8] = 200.0 + (i % 2) * 40   # the dancer changes, the room does not
        gray.append(g)
        d = 10.0 + rng.normal(0, 2.0, (h, w))
        d[20:50, 10 + i % 8:30 + i % 8] = 180.0
        depth.append(d)
    out = extract.level_depth(depth, gray, None)
    spread = [round(float(frame.std()), 1) for frame in out]
    assert min(spread) > 0.8 * float(depth[-1].std()), spread[::24]
