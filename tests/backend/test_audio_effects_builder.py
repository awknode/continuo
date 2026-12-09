"""Audio page effects, chain builder: /audio/effects/plugins, /chain and /chain/save through their agent tools.

Offline: a fake local engine stands in for ComfyUI with the comfyui-vst-chain pack 0.3 routes (plugin list, one chain's
stages, saving a chain by plugin names). Every save it receives is recorded, so the tests see exactly what was sent.
"""
from __future__ import annotations

import asyncio
import json
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools


class BuilderEngine:
    origin = "http://127.0.0.1:8188"

    def __init__(self):
        self.saved: list[dict] = []
        self.knob_reads: list[dict] = []
        self.up = True
        self.old_pack = False
        self.chains = {"film-warm": {"revision": "r1-aaa", "stages": [
            {"index": 0, "kind": "plugin", "name": "Ember", "bypass": False, "stage_mix": 1.0, "settings": "4 settings"},
            {"index": 1, "kind": "plugin", "name": "RC-20 Retro Color v2", "bypass": False, "stage_mix": 1.0, "settings": "state rc20-color-film"}]}}

    def reachable(self):
        return self.up

    def plugins(self):
        if self.old_pack:
            return None
        return {"count": 4, "plugins": [
            {"name": "Ember", "kind": "effect", "vendor": "awk studios"},
            {"name": "Analog Lab V", "kind": "instrument", "vendor": "Arturia"},
            {"name": "C:\\Evil\\x.vst3", "kind": "effect", "vendor": None},        # a path never reaches the page
            {"name": "Oldtape", "kind": "weird", "vendor": "D:\\vendors"}],
            "builtins": ["Delay", "Reverb", "os.system"]}

    def chain(self, name):
        if self.old_pack:
            return 404, None
        row = self.chains.get(name)
        if row is None:
            return 404, {"error": f"no chain named {name!r}"}
        return 200, {"name": name, "revision": row["revision"], "runnable": True, "reason": None, "description": "Warm",
                     "defaults": {}, "editable": True, "example": False, "stages": row["stages"]}

    def stage_knobs(self, spec):
        self.knob_reads.append(spec)
        if self.old_pack:
            return 404, None
        if spec.get("plugin") == "Missing":
            return 422, {"error": "plugin 'Missing' is not installed in a VST3 folder"}
        return 200, {"label": spec.get("plugin") or spec.get("builtin") or "Ember", "kind": "builtin" if "builtin" in spec else "plugin", "count": 4, "knobs": [
            {"param": "stage_mix", "label": "mix", "position": 1.0, "text": "100%", "range": [0.0, 1.0], "scale": "lin"},
            {"param": "drive", "label": "Drive\x07", "position": 0.25, "text": "25%", "table": [f"{i}%" for i in range(101)]},
            {"param": "mode", "label": "Mode", "position": 0.0, "text": "Clean", "steps": 3, "table": ["Clean", "Warm", "Hot"]},
            {"param": "../evil", "label": "x", "position": 0.5},
            {"param": "big", "label": "Big", "position": 1.5}]}

    def save_chain(self, doc):
        self.saved.append(doc)
        if doc["name"] in self.chains and not doc.get("replace"):
            return 422, {"error": f"a chain named {doc['name']!r} already exists; save with replace to overwrite it"}
        if doc.get("base") and doc["base"]["revision"] != self.chains[doc["base"]["name"]]["revision"]:
            return 422, {"error": f"chain {doc['base']['name']!r} changed since it was opened; open it again"}
        self.chains[doc["name"]] = {"revision": "r1-new", "stages": []}
        return 200, {"saved": doc["name"], "replaced": False, "kept_previous": False, "chain": {
            "name": doc["name"], "description": doc.get("description", ""), "stages": ["Ember"], "defaults": {"target_lufs": None},
            "revision": "r1-new", "runnable": True, "reason": None}}


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api):
    engine = BuilderEngine()
    handlers = load_tools().handlers_for(api)
    with mock.patch.object(api, "_audio_effects_engine", return_value=engine):
        def call(tool, /, **args):
            out = json.loads(asyncio.run(handlers[tool](args)))
            return {**(out.get("data") or {}), "ok": out["ok"]}   # a refusal answers ok false with the error in data
        yield type("Env", (), {"engine": engine, "call": staticmethod(call)})


def _post(api, path, body):
    import httpx
    from fastapi import FastAPI
    app = FastAPI()
    app.include_router(api.router)

    async def post():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return await client.post(path, json=body)
    return asyncio.run(post())


def test_plugin_list_has_names_kinds_vendors_and_never_a_path(env):
    out = env.call("continuo_audio_effects_plugins")
    assert out["ok"] is True
    assert out["plugins"] == [{"name": "Ember", "kind": "effect", "vendor": "awk studios"},
                              {"name": "Analog Lab V", "kind": "instrument", "vendor": "Arturia"},
                              {"name": "Oldtape", "kind": "unknown", "vendor": None}]
    assert out["builtins"] == ["Delay", "Reverb"]


def test_an_older_pack_says_to_update(env):
    env.engine.old_pack = True
    out = env.call("continuo_audio_effects_plugins")
    assert out["ok"] is False and "0.3" in json.dumps(out)
    out = env.call("continuo_audio_effects_chain", name="film-warm")
    assert out["ok"] is False and "0.3" in json.dumps(out)


def test_an_unreachable_engine_is_refused_in_words(env):
    env.engine.up = False
    out = env.call("continuo_audio_effects_plugins")
    assert out["ok"] is False and "not reachable" in json.dumps(out)


def test_read_one_chain_for_editing(env):
    chain = env.call("continuo_audio_effects_chain", name="film-warm")["chain"]
    assert chain["revision"] == "r1-aaa" and chain["editable"] is True
    assert [s["name"] for s in chain["stages"]] == ["Ember", "RC-20 Retro Color v2"]
    assert chain["stages"][1]["settings"] == "state rc20-color-film"


def test_save_a_new_chain_sends_names_only(env):
    out = env.call("continuo_audio_effects_chain_save", name="my-verb", description="Room",
                   stages=[{"plugin": "Ember"}, {"builtin": "Reverb", "bypass": True}, {"plugin": "Oldtape", "stage_mix": 0.5}])
    assert out["ok"] is True and out["saved"] == "my-verb" and out["chain"]["runnable"] is True
    assert env.engine.saved[-1] == {"name": "my-verb", "replace": False, "description": "Room",
                                    "stages": [{"plugin": "Ember"}, {"builtin": "Reverb", "bypass": True}, {"plugin": "Oldtape", "stage_mix": 0.5}]}


def test_edit_keeps_stages_by_index_and_sends_the_revision_it_read(env):
    out = env.call("continuo_audio_effects_chain_save", name="film-warm", replace=True, base={"name": "film-warm", "revision": "r1-aaa"},
                   stages=[{"keep": 1}, {"plugin": "Ember"}, {"keep": 0, "bypass": True}])
    assert out["ok"] is True
    assert env.engine.saved[-1]["base"] == {"name": "film-warm", "revision": "r1-aaa"}
    assert env.engine.saved[-1]["stages"] == [{"keep": 1}, {"plugin": "Ember"}, {"keep": 0, "bypass": True}]


def test_engine_refusals_come_back_in_the_engines_words(env):
    out = env.call("continuo_audio_effects_chain_save", name="film-warm", stages=[{"builtin": "Gain"}])
    assert out["ok"] is False and "already exists" in json.dumps(out)
    out = env.call("continuo_audio_effects_chain_save", name="film-warm", replace=True, base={"name": "film-warm", "revision": "r1-old"},
                   stages=[{"keep": 0}])
    assert out["ok"] is False and "changed since it was opened" in json.dumps(out)


@pytest.mark.parametrize("body", [
    {"name": "../x", "stages": [{"builtin": "Gain"}]},
    {"name": "x", "stages": []},
    {"name": "x", "stages": [{"plugin": "C:\\Plugins\\Evil.vst3"}]},
    {"name": "x", "stages": [{"plugin": "../evil"}]},
    {"name": "x", "stages": [{"builtin": "os.system"}]},
    {"name": "x", "stages": [{"builtin": "Gain", "stage_mix": 2}]},
    {"name": "x", "stages": [{"builtin": "Gain"}] * 33},
])
def test_bad_saves_never_reach_the_engine(env, api, body):
    assert _post(api, "/audio/effects/chain/save", body).status_code == 422
    assert env.engine.saved == []


@pytest.mark.parametrize("stage", [{"plugin": "Ember", "builtin": "Gain"}, {}, {"keep": 0}])
def test_a_stage_is_exactly_one_thing_and_keep_needs_a_base(env, stage):
    out = env.call("continuo_audio_effects_chain_save", name="x", stages=[stage])
    assert out["ok"] is False and env.engine.saved == []


def test_stage_knobs_carry_labels_text_and_tables_and_drop_bad_rows(env):
    out = env.call("continuo_audio_effects_stage_knobs", chain="film-warm", stage=1)
    assert out["ok"] is True and env.engine.knob_reads == [{"chain": "film-warm", "stage": 1}]
    knobs = {k["param"]: k for k in out["knobs"]}
    assert set(knobs) == {"stage_mix", "drive", "mode"}
    assert knobs["drive"]["label"] == "Drive" and len(knobs["drive"]["table"]) == 101
    assert knobs["mode"]["steps"] == 3 and knobs["mode"]["table"] == ["Clean", "Warm", "Hot"]
    assert knobs["stage_mix"]["range"] == [0.0, 1.0] and knobs["stage_mix"]["scale"] == "lin"


@pytest.mark.parametrize("body", [{}, {"plugin": "Ember", "builtin": "Gain"}, {"chain": "film-warm"}, {"stage": 1}, {"plugin": "Ember", "stage": 0}])
def test_stage_knobs_need_exactly_one_stage(env, body):
    out = env.call("continuo_audio_effects_stage_knobs", **body)
    assert out["ok"] is False and env.engine.knob_reads == []


def test_stage_knobs_refusals_and_old_packs(env):
    out = env.call("continuo_audio_effects_stage_knobs", plugin="Missing")
    assert out["ok"] is False and "not installed" in json.dumps(out)
    env.engine.old_pack = True
    out = env.call("continuo_audio_effects_stage_knobs", plugin="Ember")
    assert out["ok"] is False and "0.4" in json.dumps(out)


def test_knob_positions_are_saved_with_the_stage(env):
    out = env.call("continuo_audio_effects_chain_save", name="film-warm", replace=True, base={"name": "film-warm", "revision": "r1-aaa"},
                   stages=[{"keep": 1, "knobs": {"drive": 0.6, "stage_mix": 0.5}}, {"builtin": "Delay", "knobs": {"mix": 0.2}}])
    assert out["ok"] is True
    assert env.engine.saved[-1]["stages"] == [{"keep": 1, "knobs": {"drive": 0.6, "stage_mix": 0.5}}, {"builtin": "Delay", "knobs": {"mix": 0.2}}]


@pytest.mark.parametrize("knobs", [{"drive": 1.5}, {"drive": -0.1}, {"../x": 0.5}, {"a b": 0.1}, {f"k{i}": 0.1 for i in range(513)}])
def test_bad_knob_positions_never_reach_the_engine(env, api, knobs):
    body = {"name": "x", "stages": [{"plugin": "Ember", "knobs": knobs}]}
    assert _post(api, "/audio/effects/chain/save", body).status_code == 422
    assert env.engine.saved == []
