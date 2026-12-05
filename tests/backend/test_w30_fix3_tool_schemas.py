"""Lane w30-fix3 item 0 (HER-091): every POST route tool's schema requires exactly what its FastAPI request model requires."""
from __future__ import annotations

import importlib.util
import json

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root


def _tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("test_w30_fix3_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _body_schema(openapi, op):
    body = op.get("requestBody")
    if not body:
        return None
    schema = body["content"]["application/json"]["schema"]
    while "$ref" in schema:
        schema = openapi["components"]["schemas"][schema["$ref"].rsplit("/", 1)[-1]]
    return schema


def test_every_post_tool_schema_requires_what_the_route_requires(api):
    tools = _tools()
    schemas = tools.schemas_for(api)
    openapi = tools._app_for(api).openapi()
    mismatches = []
    for name, method, path, _ in tools.ROUTE_TOOLS:
        if method != "POST":
            continue
        op = openapi["paths"].get(path, {}).get("post")
        assert op is not None, (name, path)
        body = _body_schema(openapi, op)
        route_required = set(body.get("required", [])) if body else set()
        params = schemas[name]["parameters"]
        tool_required = set(params.get("required", []))
        tool_props = set(params.get("properties", {}))
        # The tool may require MORE than the route (agent-only rules), never less, and every required route field must be offered.
        missing = route_required - tool_required
        unoffered = route_required - tool_props if params.get("additionalProperties") is False else set()
        if body is not None:
            route_props = set(body.get("properties", {}))
            if route_props != tool_props:
                mismatches.append((name, path, "properties", sorted(route_props ^ tool_props)))
        if missing or unoffered:
            mismatches.append((name, path, "required", sorted(missing | unoffered)))
    assert mismatches == [], json.dumps(mismatches, indent=1)


# The Hermes chain of HER-091 on tool answers only: analysis -> evidence import {track_sha256} -> map -> fit_to_beats.
from tests.backend.test_w25_audio2_her088 import env  # noqa: E402,F401  (fixture: a real song analysed by librosa)


def test_hermes_chain_analysis_evidence_import_map_fit_to_beats(env):  # noqa: F811
    schemas = _tools().schemas_for(env.api)

    def accepted(name, args):
        # Hermes' tool layer refuses arguments outside the registered schema (the artist's window: HER-091).
        params = schemas[name]["parameters"]
        assert set(params.get("required", [])) <= set(args), (name, params)
        if params.get("additionalProperties") is False:
            assert set(args) <= set(params.get("properties", {})), (name, sorted(args), params)

    accepted("continuo_music_analysis", {"path": "x", "project_ref": env.ref})
    accepted("continuo_music_evidence_import", {"track_sha256": "0" * 64})
    accepted("continuo_music_map", {"track_sha256": "0" * 64, "evidence_id": "0" * 64, "project_ref": env.ref})
    analysis = env.call("continuo_music_analysis", path=str(env.copy), project_ref=env.ref)
    assert analysis["ok"], analysis
    sha = analysis["data"].get("track_sha256") or analysis["data"].get("source_sha256")
    assert isinstance(sha, str) and len(sha) == 64, sorted(analysis["data"])
    imported = env.call("continuo_music_evidence_import", track_sha256=sha)
    assert imported["ok"], imported
    evidence_id = imported["data"]["evidence_id"]
    mapped = env.call("continuo_music_map", track_sha256=sha, evidence_id=evidence_id, project_ref=env.ref)
    assert mapped["ok"], mapped
    music_map = mapped["data"]["map"]
    seconds = float(analysis["data"].get("duration") or analysis["data"].get("duration_seconds") or 12.0)
    placed = env.call("continuo_use_in_cut", project_ref=env.ref,
                      song={"track_sha256": sha, "map_id": music_map["map_id"], "seconds": seconds})
    assert placed["ok"], placed
    take = {"source": {"kind": "take", "ref": "t1"}, "source_in_frame": 0, "duration_frames": 30,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": False}}
    added = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=placed["data"]["revision"],
                     ops=[{"op": "append", "clip": take}])
    assert added["ok"], added
    fit = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=added["data"]["revision"],
                   ops=[{"op": "fit_to_beats", "clips": added["data"]["created"], "grid": "beat", "map": music_map}])
    assert fit["ok"], fit
    result = fit["data"]["results"][0]
    assert result["fitted"] and not result["skipped"], result


def test_fit_to_beats_and_snap_speed_key_say_where_map_comes_from():
    tools = _tools()
    text = next(d for n, _m, _p, d in tools.ROUTE_TOOLS if n == "continuo_timeline_apply")
    assert text.count("fit_to_beats") >= 2 and "the map comes from continuo_music_map" in text
