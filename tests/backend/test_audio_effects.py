"""Audio page effects: /audio/effects/* through their agent tools.

Offline: a real project store, real ffmpeg, and a fake local engine that stands in for ComfyUI with the
comfyui-vst-chain node pack: its read-only chain list (with revisions) and health, and a VSTChain run that really
processes the uploaded sound with ffmpeg (a gain, so loudness and true peak are measured on real bytes). Every call
is recorded, so the tests see GET /queue before the one submit and which graph was sent.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import subprocess
import time
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
ROOT = Path(__file__).resolve().parents[2]


def _ff(*args):
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


class FakeEngine:
    """ComfyUI with the VST chain pack: chains whose revision follows their content, and a run that applies a gain."""

    origin = "http://127.0.0.1:8188"

    def __init__(self, scratch: Path):
        self.scratch = scratch
        self.calls: list[tuple[str, object]] = []
        self.graphs: list[dict] = []
        self.uploads: dict[str, bytes] = {}
        self.classes = {"LoadAudio", "VSTChain", "SaveAudio"}
        self.health = {"ok": True, "missing": []}
        self.fail_next = None
        self.chain_defs = {
            "warm-master": {"description": "Gentle warmth.", "stages": ["LowShelfFilter", "Compressor"], "target_lufs": -14.0, "gain_db": -6.0},
            "big-room": {"description": "A large room.", "stages": ["Reverb"], "target_lufs": -18.0, "gain_db": -3.0},
            "plugin-example": {"description": "Template.", "stages": ["YourSaturator"], "target_lufs": -16.0, "runnable": False,
                               "reason": "YourSaturator: plugin 'YourSaturator' is not installed in a VST3 folder"},
        }

    def revision(self, name):
        return "r1-" + hashlib.sha256(json.dumps(self.chain_defs[name], sort_keys=True).encode()).hexdigest()[:32]

    def reachable(self):
        self.calls.append(("reachable", None))
        return True

    def is_local(self):
        return True

    def object_info(self, name):
        return {name: {}} if name in self.classes else None

    def pack_health(self):
        return self.health

    def chains(self):
        self.calls.append(("chains", None))
        return {"count": len(self.chain_defs), "chains": [
            {"name": n, "description": d["description"], "stages": d["stages"], "defaults": {"target_lufs": d["target_lufs"], "ceiling_db": None, "tail_seconds": None},
             "revision": self.revision(n), "runnable": d.get("runnable", True), "reason": d.get("reason")} for n, d in self.chain_defs.items()]}

    def queue(self):
        self.calls.append(("queue", None))
        return {"queue_running": [], "queue_pending": []}

    def upload(self, data, filename):
        self.calls.append(("upload", filename))
        self.uploads[filename] = data
        return f"{filename} [temp]"

    def submit(self, graph):
        self.calls.append(("submit", None))
        self.graphs.append(graph)
        return f"prompt-{len(self.graphs)}"

    def history(self, prompt_id):
        graph = self.graphs[int(prompt_id.split("-")[1]) - 1]
        if self.fail_next:
            message, self.fail_next = self.fail_next, None
            return {"status": {"status_str": "error", "completed": False, "messages": [["execution_error", {"exception_message": message}]]}, "outputs": {}}
        return {"status": {"status_str": "success", "completed": True}, "outputs": {"3": {"audio": [{"filename": f"{prompt_id}.flac", "subfolder": "fs-effects", "type": "output"}]}}}

    def progress(self, prompt_id):
        return 0.5

    def view(self, ref):
        prompt_id = ref["filename"].split(".")[0]
        graph = self.graphs[int(prompt_id.split("-")[1]) - 1]
        source_name = graph["1"]["inputs"]["audio"].replace(" [temp]", "")
        src = self.scratch / f"engine-in-{prompt_id}{Path(source_name).suffix}"
        src.write_bytes(self.uploads[source_name])
        gain = self.chain_defs[graph["2"]["inputs"]["chain"]]["gain_db"]
        out = self.scratch / f"engine-{prompt_id}.flac"
        # Mono comes back stereo, as the pack does; SaveAudio writes 16-bit FLAC.
        pad = f",apad=pad_dur={self.tail}" if getattr(self, "tail", 0) else ""
        _ff("-i", str(src), "-af", f"volume={gain}dB{pad}", "-ac", "2", "-c:a", "flac", "-sample_fmt", "s16", str(out))
        return out.read_bytes()


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"; directory.mkdir()
    folder = tmp_path / "Film"; folder.mkdir()
    created = store.create_project(directory, name="Harbour", approved_roots=[str(folder)])
    song = folder / "porch-theme.wav"
    _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=48000:d=4", "-af", "volume=0.3", "-ac", "2", "-c:a", "pcm_s16le", str(song))
    engine = FakeEngine(tmp_path)
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "_audio_effects_engine", return_value=engine),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    def wait(job_id):
        for _ in range(300):
            out = call("continuo_audio_effects_status", job_id=job_id)["data"]
            if out["status"] != "running":
                return out
            time.sleep(0.05)
        raise AssertionError("effects job did not end")

    roots = [str(folder)]
    ref = {"project_id": created["project"]["project_id"]}

    def listed(name):
        rows = call("continuo_audio_effects_chains")["data"]["chains"]
        return next(r for r in rows if r["name"] == name)

    def apply(name="warm-master", **extra):
        body = {"path": str(song), "approved_roots": roots, "project_ref": ref, "chain": name, "revision": listed(name)["revision"], **extra}
        return call("continuo_audio_effects_start", **body)
    yield type("Env", (), {"call": staticmethod(call), "wait": staticmethod(wait), "engine": engine, "song": song, "folder": folder, "roots": roots,
                           "ref": ref, "listed": staticmethod(listed), "apply": staticmethod(apply), "directory": directory})
    for patch in patches:
        patch.stop()


def submits(engine):
    return sum(1 for c in engine.calls if c[0] == "submit")


def test_pinned_graph_holds_its_sha256_and_sends_only_declared_settings(api):
    fx = api._audio_effects_module
    entry, graph = fx.load_apply()
    assert {n["class_type"] for n in graph.values()} == set(entry["required_classes"]) == {"LoadAudio", "VSTChain", "SaveAudio"}
    effective = fx.settings("target", -16.0, {"defaults": {"target_lufs": -14.0}})
    compiled = fx.compile_graph("abc.wav [temp]", "warm-master", effective, "r1-x")
    assert compiled["1"]["inputs"]["audio"] == "abc.wav [temp]" and all("_meta" not in n for n in compiled.values())
    assert compiled["2"]["inputs"] | {"audio": None} == {"audio": None, "chain": "warm-master", "loudness": "target", "target_lufs": -16.0,
                                                          "ceiling_dbtp": -1.0, "tail_seconds": -1.0, "expected_revision": "r1-x"}
    manifest = fx.manifest()
    assert manifest["policy"]["custom_node_install"] == "never" and manifest["policy"]["model_download"] == "never_automatic"
    for bad in ('[{"builtin": "Gain"}]', "C:/chains/x.json", "../x", "", "a" * 81):
        with pytest.raises(fx.EffectsError):
            fx.check_chain_name(bad)


def test_settings_keep_chain_default_off_and_target_apart(api):
    fx = api._audio_effects_module
    row = {"defaults": {"target_lufs": -18.0}}
    assert fx.settings("chain", None, row) == {"loudness": "chain", "target_lufs": -18.0, "ceiling_dbtp": -1.0}
    assert fx.settings("off", -14.0, row) == {"loudness": "off", "target_lufs": None, "ceiling_dbtp": -1.0}
    assert fx.settings("target", -23.0, row)["target_lufs"] == -23.0
    assert fx.settings("chain", None, {"defaults": {}})["target_lufs"] is None  # a chain without a target: no loudness gain
    with pytest.raises(fx.EffectsError):
        fx.settings("target", -9.0, row)  # only the listed targets


def test_ceiling_check_allows_ffmpeg_true_peak_overread(api, monkeypatch, tmp_path):
    fx = api._audio_effects_module
    monkeypatch.setattr(fx, "probe", lambda path, ffmpeg: {"seconds": 4.0, "channels": 2, "sample_rate": 48000})
    effective = {"loudness": "off", "target_lufs": None, "ceiling_dbtp": -1.0}
    for peak, held in ((-0.5, True), (-1.0, True), (-0.3, False)):
        monkeypatch.setattr(fx, "loudness_of", lambda path, ffmpeg, p=peak: (-16.0, p))
        assert fx.measure(tmp_path / "x.flac", {"seconds": 4.0, "channels": 2}, effective, "ffmpeg")["ceiling_held"] is held


def test_readiness_names_each_state(api):
    fx = api._audio_effects_module
    rows = fx.chain_rows({"chains": [{"name": "a", "revision": "r1-a", "runnable": True}, {"name": "b", "revision": "r1-b", "runnable": False, "reason": "missing plugin"},
                                     {"name": "C:/evil", "revision": "r", "runnable": True}]})
    assert [r["name"] for r in rows] == ["a", "b"]  # a pack answer never brings a path in
    ok = {"LoadAudio": {}, "VSTChain": {}, "SaveAudio": {}}
    assert fx.readiness(reachable=False, object_info=None, pack_health=None, chains=None)["state"] == "engine_unreachable"
    assert fx.readiness(reachable=True, object_info={"LoadAudio": {}, "SaveAudio": {}}, pack_health=None, chains=None)["state"] == "pack_missing"
    assert fx.readiness(reachable=True, object_info=ok, pack_health={"ok": False, "missing": ["pedalboard: ModuleNotFoundError"]}, chains=[])["state"] == "engine_not_ready"
    assert fx.readiness(reachable=True, object_info=ok, pack_health={"ok": True}, chains=[rows[1]])["state"] == "no_chains"
    assert fx.readiness(reachable=True, object_info=ok, pack_health={"ok": True}, chains=rows, chain="b") == {"ready": False, "state": "chain_unavailable", "reason": "missing plugin"}
    assert fx.readiness(reachable=True, object_info=ok, pack_health={"ok": True}, chains=rows, chain="a")["ready"] is True


def test_apply_measures_the_returned_file_and_reuses_an_unchanged_repeat(env):
    started = env.apply("warm-master", loudness="off")["data"]
    assert started["status"] == "running" and started["job_id"].startswith("fx_")
    done = env.wait(started["job_id"])
    assert done["status"] == "done", done
    result = done["result"]
    m = result["measured"]
    assert m["channels"] == 2 and m["seconds"] == pytest.approx(4.0, abs=0.05) and m["longer_by_seconds"] == pytest.approx(0, abs=0.05)
    assert m["loudness_status"] == "off" and m["lufs"] is not None and m["true_peak_dbtp"] < -1.0 and m["ceiling_held"] is True
    assert [c[0] for c in env.engine.calls if c[0] in ("upload", "queue", "submit")] == ["upload", "queue", "submit"]  # GET /queue before the one submit
    graph = env.engine.graphs[0]
    assert {n["class_type"] for n in graph.values()} == {"LoadAudio", "VSTChain", "SaveAudio"}
    assert graph["2"]["inputs"]["loudness"] == "off" and graph["2"]["inputs"]["expected_revision"] == result["revision"]
    assert graph["2"]["inputs"]["ceiling_dbtp"] == -1.0
    # Unchanged repeat: answered from the kept result, nothing submitted.
    again = env.apply("warm-master", loudness="off")["data"]
    assert again["status"] == "done" and again["job_id"] is None and again["result"]["result_id"] == result["result_id"] and submits(env.engine) == 1
    read = env.call("continuo_audio_effects_read", path=str(env.song), approved_roots=env.roots, project_ref=env.ref, chain="warm-master", loudness="off")["data"]
    assert read["result"]["result_id"] == result["result_id"] and read["engine"] == {"label": "VST chain", "local": True}
    assert read["contract"] == {"loudness_targets": [-14.0, -16.0, -23.0], "ceiling_dbtp": -1.0, "max_channels": 2}
    # Other settings are another render.
    other = env.apply("warm-master", loudness="target", target_lufs=-16.0)["data"]
    assert env.wait(other["job_id"])["result"]["measured"]["loudness_status"] in ("target_met", "target_missed") and submits(env.engine) == 2


def test_a_same_name_chain_edit_renders_again(env):
    first = env.wait(env.apply("warm-master")["data"]["job_id"])["result"]
    env.engine.chain_defs["warm-master"]["gain_db"] = -9.0  # the artist edits the chain file; its name stays
    second = env.apply("warm-master")["data"]
    assert second["status"] == "running", second  # not the old audio from the kept result
    result = env.wait(second["job_id"])["result"]
    assert result["revision"] != first["revision"] and result["result_id"] != first["result_id"] and submits(env.engine) == 2


def test_an_edit_between_list_and_apply_is_refused(env):
    seen = env.listed("warm-master")["revision"]
    env.engine.chain_defs["warm-master"]["gain_db"] = -2.0
    refused = env.call("continuo_audio_effects_start", path=str(env.song), approved_roots=env.roots, project_ref=env.ref, chain="warm-master", revision=seen)
    assert refused["ok"] is False and refused["data"]["error"]["code"] == "effects_chain_changed" and submits(env.engine) == 0


def _post(api, path, body):
    import httpx
    from fastapi import FastAPI
    app = FastAPI()
    app.include_router(api.router)

    async def post():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return await client.post(path, json=body)
    return asyncio.run(post())


@pytest.mark.parametrize("chain", ['[{"builtin":"Gain"}]', '{"chain":[]}', "C:/x/chain.json", "../user/chains/x", "/etc/passwd"])
def test_inline_json_or_a_path_is_refused_with_422(env, api, chain):
    body = {"path": str(env.song), "approved_roots": env.roots, "project_ref": env.ref, "chain": chain, "revision": "r1-x"}
    assert _post(api, "/audio/effects/start", body).status_code == 422
    assert _post(api, "/audio/effects/read", {k: v for k, v in body.items() if k != "revision"}).status_code == 422
    assert env.call("continuo_audio_effects_start", **body)["ok"] is False
    assert submits(env.engine) == 0 and not any(c[0] == "upload" for c in env.engine.calls)


def test_more_than_two_channels_is_refused_before_queueing(env):
    six = env.folder / "surround.wav"
    _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=48000:d=1", "-af", "pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0", "-c:a", "pcm_s16le", str(six))
    out = env.call("continuo_audio_effects_start", path=str(six), approved_roots=env.roots, project_ref=env.ref, chain="warm-master", revision=env.listed("warm-master")["revision"])
    assert out["ok"] is False and out["data"]["error"]["code"] == "effects_too_many_channels" and submits(env.engine) == 0
    assert not any(c[0] == "upload" for c in env.engine.calls)


def test_stop_and_error_keep_nothing_and_write_nothing_to_media(env, api):
    output = env.directory / "output"
    env.engine.fail_next = "vst-chain: ValueError: Ember: plugin could not open headless"
    failed = env.wait(env.apply("warm-master")["data"]["job_id"])
    assert failed["status"] == "error" and failed["error"]["message"] == "The engine stopped: ValueError: Ember: plugin could not open headless"
    effects_root = Path(api._audio_effects_dir("0" * 64)).parent
    assert not effects_root.exists() or not [p for p in effects_root.iterdir() if not p.name.startswith(".")]
    with mock.patch.object(env.engine, "history", return_value=None):
        started = env.apply("big-room")["data"]
        stopped = env.call("continuo_audio_effects_stop", job_id=started["job_id"])["data"]
        assert stopped["job_id"] == started["job_id"]
        assert env.wait(started["job_id"])["status"] == "stopped"
    assert not effects_root.exists() or not [p for p in effects_root.iterdir() if not p.name.startswith(".")]
    assert not (output / "Effects").exists()
    assert env.call("continuo_audio_effects_status", job_id="fx_" + "0" * 32)["data"]["reason_code"] == "effects_job_unknown"


def test_not_ready_states_are_refused_with_their_reason(env):
    env.engine.classes.discard("VSTChain")
    read = env.call("continuo_audio_effects_read", path=str(env.song), approved_roots=env.roots, project_ref=env.ref)["data"]
    assert read["readiness"]["state"] == "pack_missing" and read["result"] is None
    out = env.call("continuo_audio_effects_start", path=str(env.song), approved_roots=env.roots, project_ref=env.ref, chain="warm-master", revision="r1-x")
    assert out["data"]["error"]["code"] == "effects_not_ready" and "node pack" in out["data"]["error"]["message"]
    env.engine.classes.add("VSTChain")
    unavailable = env.call("continuo_audio_effects_read", path=str(env.song), approved_roots=env.roots, project_ref=env.ref, chain="plugin-example")["data"]["readiness"]
    assert unavailable["state"] == "chain_unavailable" and "YourSaturator" in unavailable["reason"]
    env.engine.health = {"ok": False, "missing": ["pedalboard: ModuleNotFoundError"]}
    assert env.call("continuo_audio_effects_chains")["data"]["readiness"]["state"] == "engine_not_ready"


def test_play_and_add_use_the_auditioned_result_and_reuse_identical_bytes(env):
    result = env.wait(env.apply("warm-master")["data"]["job_id"])["result"]
    body = {"path": str(env.song), "approved_roots": env.roots, "result_id": result["result_id"]}
    with_ref = {**body, "project_ref": env.ref}
    sound = env.call("continuo_audio_effects_sound", **with_ref)["data"]
    assert sound["mime"] == "audio/flac" and sound["which"] == "result" and len(sound["data_b64"]) > 1000
    source = env.call("continuo_audio_effects_sound", which="source", **with_ref)["data"]
    assert source["which"] == "source" and source["data_b64"] != sound["data_b64"]
    env.engine.chain_defs["warm-master"]["gain_db"] = -12.0  # edited after the audition: Add still adds what was heard
    added = env.call("continuo_audio_effects_to_media", project_ref=env.ref, **body)["data"]
    target = env.directory / "output" / "Effects"   # two levels below the project folder, where Media reads
    files = sorted(p.name for p in target.iterdir())
    assert len(files) == 1 and files[0].endswith(" · porch-theme · warm-master.flac") and added["added"]["name"] == files[0]
    assert added["folder"] == "Effects" and added["added"]["path"] == str(target / files[0])
    assert __import__("re").fullmatch(r"[^_]+_audio_free_1_\d{8}-\d{6}", files[0].split(" · ")[0]), files
    kept = (target / files[0]).read_bytes()
    assert added["added"]["item_id"] == "file:" + hashlib.sha256(kept).hexdigest() and added["added"]["result_id"] == result["result_id"]
    again = env.call("continuo_audio_effects_to_media", project_ref=env.ref, **body)["data"]
    assert again["added"]["name"] == files[0] and sorted(p.name for p in target.iterdir()) == files  # same bytes: nothing new
    # A result of another file is not this file's result.
    other = env.folder / "other.wav"
    _ff("-f", "lavfi", "-i", "sine=f=330:sample_rate=48000:d=1", "-c:a", "pcm_s16le", str(other))
    refused = env.call("continuo_audio_effects_sound", path=str(other), approved_roots=env.roots, project_ref=env.ref, result_id=result["result_id"])
    assert refused["ok"] is False and refused["data"]["error"]["code"] == "effects_missing"
    assert env.song.read_bytes()  # the source is never changed


# ---- Automation: knobs that move over the song ---------------------------------------------------------------------
LANES = [{"stage": 0, "param": "wet_level", "points": [[0, 0.0], [2.0, 0.8, "smooth"], [3.5, 0.2, "hold"]]},
         {"stage": 0, "param": "stage_mix", "points": [[0.5, 1]]}]


def test_automation_goes_to_the_engine_in_one_canonical_form_and_keys_the_render(env):
    env.engine.health = {"ok": True, "missing": [], "pack_version": "0.4.0"}
    plain = env.wait(env.apply("big-room")["data"]["job_id"])
    assert "automation" not in env.engine.graphs[-1]["2"]["inputs"]          # without lanes the graph is as before
    done = env.wait(env.apply("big-room", automation=LANES)["data"]["job_id"])
    sent = json.loads(env.engine.graphs[-1]["2"]["inputs"]["automation"])
    assert sent == {"lanes": [{"stage": 0, "param": "stage_mix", "points": [[0.5, 1.0]]},
                              {"stage": 0, "param": "wet_level", "points": [[0.0, 0.0], [2.0, 0.8, "smooth"], [3.5, 0.2, "hold"]]}]}
    facts = done["result"]["settings"]["automation"]
    assert facts["lanes"] == 2 and len(facts["digest"]) == 64 and done["result"]["result_id"] != plain["result"]["result_id"]
    again = env.apply("big-room", automation=list(reversed(LANES)))["data"]          # the same drawing: the kept render
    assert again["stage"] == "stored" and submits(env.engine) == 2
    moved = [{**LANES[0], "points": [[0, 0.0], [2.0, 0.9, "smooth"]]}]
    env.wait(env.apply("big-room", automation=moved)["data"]["job_id"])
    assert submits(env.engine) == 3


@pytest.mark.parametrize("lanes", [
    [{"stage": 0, "param": "wet_level", "points": [[2, 0.5], [1, 0.5]]}],        # times out of order
    [{"stage": 0, "param": "wet_level", "points": [[0, 1.5]]}],                  # past full travel
    [{"stage": 0, "param": "wet_level", "points": [[0, 0.5, "wobble"]]}],        # unknown shape
    [{"stage": 0, "param": "../x", "points": [[0, 0.5]]}],                       # not a knob key
    [{"stage": 0, "param": "wet_level", "points": [[0, 0.5]]}] * 2,              # one knob, two lanes
])
def test_bad_automation_is_refused_before_anything_is_queued(env, lanes):
    env.engine.health = {"ok": True, "missing": [], "pack_version": "0.4.0"}
    out = env.apply("big-room", automation=lanes)
    assert out["ok"] is False and submits(env.engine) == 0


def test_automation_needs_a_pack_that_can_move_knobs(env):
    env.engine.health = {"ok": True, "missing": [], "pack_version": "0.2.1"}
    out = env.apply("big-room", automation=LANES)
    assert out["ok"] is False and "0.3" in json.dumps(out) and submits(env.engine) == 0


# ---- Preview: only IN -> OUT, with a run-up the result never holds --------------------------------------------------
def test_a_preview_renders_in_to_out_with_its_run_up_cut_off_and_the_lanes_on_its_own_clock(env):
    env.engine.health = {"ok": True, "missing": [], "pack_version": "0.4.0"}
    lane = [{"stage": 0, "param": "wet_level", "points": [[0, 0.0], [2.0, 1.0], [3.5, 0.2, "hold"]]}]
    env.engine.tail = 1.5  # the engine renders a tail past the input (a reverb's): the preview still ends at OUT
    done = env.wait(env.apply("big-room", automation=lane, loudness="target", target_lufs=-14, preview={"start": 2.5, "end": 3.5})["data"]["job_id"])
    result = done["result"]
    assert abs(result["measured"]["seconds"] - 1.0) < 0.05                        # IN -> OUT only, the run-up is cut
    assert result["settings"]["preview"] == {"start": 2.5, "end": 3.5} and result["settings"]["loudness"] == "off"
    sent = json.loads(env.engine.graphs[-1]["2"]["inputs"]["automation"])["lanes"][0]["points"]
    # The engine's clock starts 2 s before IN (the run-up): 0.5 s into the song the lane is at 0.25, at 2 s it is 1.
    assert sent[0] == [0.0, 0.25] and sent[1] == [1.5, 1.0] and sent[-1] == [3.0, 0.2]
    again = env.apply("big-room", automation=lane, preview={"start": 2.5, "end": 3.5})["data"]
    assert again["stage"] == "stored"
    full = env.wait(env.apply("big-room", automation=lane)["data"]["job_id"])     # a preview is never the song's render
    assert full["result"]["result_id"] != result["result_id"] and "preview" not in full["result"]["settings"]


@pytest.mark.parametrize("window", [{"start": 3.0, "end": 3.1}, {"start": 3.9, "end": 9.0}, {"start": 5, "end": 6}])
def test_a_preview_is_a_short_stretch_inside_the_song(env, window):
    out = env.apply("big-room", preview=window)
    assert out["ok"] is False and submits(env.engine) == 0


def test_lane_position_follows_the_packs_curves(api):
    fx = api._audio_effects_module
    pts = [[1.0, 0.0], [3.0, 1.0, "smooth"], [4.0, 0.0, "hold"]]
    assert fx.lane_position(pts, 0.0) == 0.0 and fx.lane_position(pts, 2.0) == pytest.approx(0.5)
    assert fx.lane_position(pts, 1.5) == pytest.approx((1 - __import__("math").cos(__import__("math").pi * 0.25)) / 2)
    assert fx.lane_position(pts, 3.99) == 1.0 and fx.lane_position(pts, 4.0) == 0.0 and fx.lane_position(pts, 9) == 0.0
