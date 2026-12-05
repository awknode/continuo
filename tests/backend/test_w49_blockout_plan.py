"""VID-214: the page's blockout plan takes its numbers from the backend's read of the target, frame for frame.

The clip the Previz renders for "Use as blockout" must have exactly the References take's canvas and frame count, and
the take is never shorter than the shot. planning/blockout-plan.js holds no model's numbers: it asks POST
/generation/take-length (Hermes' continuo_take_length) and uses the answer. Here node runs the page module with an
``ask`` that answers from the real backend handler; a second fake target with another grid (8k+1 frames at 16 fps)
goes through the same page code with no change. The prompt lines it adds are the backend clip's <Video 1> lines
(planning/previz_clip.PROMPT_FRAGMENT).
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import re
import subprocess
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api, node_executable, node_modules, repository_root
from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_w49_take_length import FAKE, FAKE_MANIFEST, SHOTS, _fake_catalog, _grid_8k1

ROOT = repository_root()
PAGE = ROOT / "desktop/film-suite/src/planning/blockout-plan.js"


def _clip_module():
    spec = importlib.util.spec_from_file_location("w49_previz_clip", ROOT / "backend/film-suite/dashboard/planning/previz_clip.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run_js(tmp_path, cases, answers=None):
    """Run the page module; ``answers`` are the backend's answers in the order the page asks (each test checks the
    asked bodies)."""
    exe = node_executable()
    assert exe is not None, "node is required for the page module"
    nm = node_modules("esbuild")
    (tmp_path / "cases.json").write_text(json.dumps({**cases, "answers": answers or []}), encoding="utf-8")
    script = tmp_path / "plan.cjs"
    script.write_text(
        "const esbuild = require(" + json.dumps(str(nm / "esbuild")) + ")\n"
        "const out = esbuild.buildSync({ entryPoints: [" + json.dumps(str(PAGE)) + "], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' })\n"
        "const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports)\n"
        "const c = JSON.parse(require('fs').readFileSync(" + json.dumps(str(tmp_path / "cases.json")) + ", 'utf8'))\n"
        "const asked = []\n"
        "const ask = async (url, body) => { asked.push({ url, body }); const hit = c.answers[asked.length - 1]; if (!hit) throw new Error('no backend answer'); return hit }\n"
        "const cam = (p, s) => `${p.replace(/\\s+$/, '')}${p.trim() ? '\\n' : ''}Camera: ${s}.`\n"
        ";(async () => {\n"
        "  const plans = []; for (const p of c.plans) plans.push(await m.exports.blockoutPlan({ ...p, ask }))\n"
        "  console.log(JSON.stringify({ exports: Object.keys(m.exports).sort(), asked, plans, prompts: c.prompts.map(p => m.exports.withBlockoutLines(p, c.fragment, cam)) }))\n"
        "})()\n", encoding="utf-8")
    return json.loads(subprocess.run([str(exe), str(script)], capture_output=True, text=True, check=True).stdout)


def _target(api, target_id):
    for provider in api._generation_registry.catalog()["providers"]:
        for target in provider["targets"]:
            if target["id"] == target_id:
                return target
    raise AssertionError(f"no {target_id}")


def _backend_answers(api, requests):
    """The real route answers (through the Hermes tool handler) for each request body the page will send."""
    handler = load_tools().handlers_for(api)["continuo_take_length"]
    out = []
    for body in requests:
        got = json.loads(asyncio.run(handler(dict(body))))
        assert got["ok"], got
        out.append(got["data"])
    return out


def _plans_for(api, target, shots, aspect="16:9"):
    requests = [{"target_id": target["id"], "seconds": s, "aspect": aspect} for s in shots]
    return [{"target": target, "seconds": s, "aspect": aspect} for s in shots], requests


def test_the_take_is_never_shorter_than_the_shot_and_has_the_backends_frames_and_canvas(tmp_path):
    api = load_repository_plugin_api()
    h3c = api._h3c_module
    target = _target(api, h3c.REFERENCES_TARGET_ID)
    plans, requests = _plans_for(api, target, [*SHOTS, 8])
    plans += [{"target": target, "seconds": 20, "aspect": "9:16"}, {"target": target, "seconds": 6.4, "aspect": "4:3"}]
    requests += [{"target_id": target["id"], "seconds": 20, "aspect": "9:16"}, {"target_id": target["id"], "seconds": 6.4, "aspect": "4:3"}]
    answers = _backend_answers(api, requests)
    js = _run_js(tmp_path, {"plans": plans, "prompts": [], "fragment": {}}, answers)
    assert [a["body"] for a in js["asked"]] == requests and {a["url"] for a in js["asked"]} == {"/generation/take-length"}
    grid = h3c.frame_lengths()
    for seconds, plan in zip(SHOTS, js["plans"]):
        # the shortest length on the model's frame grid that holds the shot
        assert plan["frames"] in grid and plan["frames"] >= seconds * 24 and grid[grid.index(plan["frames"]) - 1] < seconds * 24, plan
        assert plan["fps"] == 24 and plan["holds_shot"] is True
        assert (plan["width"], plan["height"]) == h3c.canvas("16:9 (Widescreen)", plan["megapixels"]) == (864, 480)
    assert [(p["duration_seconds"], p["frames"]) for p in js["plans"][:4]] == [(6, 141), (6, 158), (6, 158), (8, 192)]
    assert js["plans"][0]["note"].startswith("The shot is 5.2 s; the take is 5.88 s (141 frames)")
    eight, long, odd = js["plans"][4:]
    # the w48 pier shot: 8 s at Draft 16:9 is 864 x 480, 192 frames, nothing to say
    assert {k: eight[k] for k in ("duration_seconds", "aspect_ratio", "frames", "width", "height", "note")} == \
        {"duration_seconds": 8, "aspect_ratio": "16:9 (Widescreen)", "frames": 192, "width": 864, "height": 480, "note": ""}
    assert long["duration_seconds"] == 15 and long["aspect_ratio"] == "9:16 (Portrait Widescreen)" and long["frames"] == h3c.effective_frames(15)
    assert long["holds_shot"] is False and long["note"].startswith("The shot is 20 s; the longest take MiniMax H3 · References renders is")
    assert odd["duration_seconds"] == 6 and odd["frames"] == 158 and odd["aspect_ratio"] == "4:3 (Standard)"
    assert (odd["width"], odd["height"]) == h3c.canvas("4:3 (Standard)", odd["megapixels"])
    # every plan is the backend's answer, number for number
    for want, plan in zip(answers, js["plans"]):
        assert {k: plan[k] for k in ("duration_seconds", "frames", "fps", "width", "height", "seconds", "note")} == \
            {k: want[k] for k in ("duration_seconds", "frames", "fps", "width", "height", "seconds", "note")}


def test_a_second_model_with_another_grid_goes_through_the_same_page_code(tmp_path):
    api = load_repository_plugin_api()
    original = api._take_length_manifest
    with mock.patch.object(api._generation_registry, "catalog", return_value=_fake_catalog(api, [FAKE])), \
            mock.patch.object(api, "_take_length_manifest", side_effect=lambda tid: FAKE_MANIFEST if tid == FAKE["id"] else original(tid)):
        plans, requests = _plans_for(api, FAKE, SHOTS)
        answers = _backend_answers(api, requests)
    js = _run_js(tmp_path, {"plans": plans, "prompts": [], "fragment": {}}, answers)
    assert [a["body"] for a in js["asked"]] == requests
    for seconds, plan in zip(SHOTS, js["plans"]):
        assert plan["fps"] == 16 and plan["frames"] == _grid_8k1(plan["duration_seconds"]) >= seconds * 16, plan
        assert (plan["width"], plan["height"]) == (848, 480) and plan["aspect_ratio"] == "16:9"
    assert [(p["duration_seconds"], p["frames"]) for p in js["plans"]] == [(6, 97), (6, 97), (7, 113), (8, 129)]


def test_the_page_module_holds_no_model_numbers_and_refuses_in_words(tmp_path):
    code = "\n".join(line.split("//")[0] for line in PAGE.read_text(encoding="utf-8").splitlines() if not line.lstrip().startswith(("*", "/**")))
    assert not re.search(r"\b(17|24|32|768|1344)\b", code), "the page carries a model's numbers"
    api = load_repository_plugin_api()
    target = _target(api, api._h3c_module.REFERENCES_TARGET_ID)
    gone = {**target, "id": "no-such-model"}
    t2v = _target(api, "minimax-h3-t2v")
    requests = [{"target_id": "no-such-model", "seconds": 6, "aspect": "16:9"}, {"target_id": "minimax-h3-t2v", "seconds": 6, "aspect": "16:9"}]
    js = _run_js(tmp_path, {"plans": [{"target": gone, "seconds": 6, "aspect": "16:9"}, {"target": t2v, "seconds": 6, "aspect": "16:9"}],
                            "prompts": [], "fragment": {}}, _backend_answers(api, requests))
    assert js["exports"] == ["BLOCKOUT_CAMERA", "blockoutPlan", "withBlockoutLines"] and [a["body"] for a in js["asked"]] == requests
    unknown, no_canvas = js["plans"]
    assert unknown == {"refused": {"reason_code": "take_target_unknown",
                                   "message": "The length of a take on no-such-model cannot be worked out: no video model of that name is offered."}}
    assert no_canvas == {"refused": {"reason_code": "take_canvas_unknown", "message": "The engine sets the canvas from the aspect and size when it renders."}}


def test_the_prompt_gets_the_clip_lines_once(tmp_path):
    fragment = _clip_module().PROMPT_FRAGMENT
    six = ("subject_definitions:\n<Subject 1> is the pier at dusk in <Picture 1>.\n\nsummary:\nA push in.\n\n"
           "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - the pier.\n\ndetailed_description:\n[Shot 1] The camera pushes in.")
    plain = "She walks to the ferry.\nCamera: pans left."
    js = _run_js(tmp_path, {"plans": [], "prompts": [six, plain, ""], "fragment": fragment})
    got_six, got_plain, got_empty = js["prompts"]
    lines = got_six.split("\n")
    assert lines[1:3] == ["<Subject 1> is the pier at dusk in <Picture 1>.", fragment["definition"]]
    at = lines.index("retention_analysis:")
    assert lines[at + 1:at + 3] == ["<Subject 1> (appears in [Shot 1]): fully_preserved - the pier.", fragment["retention"]]
    assert got_six.count("<Video 1>") == 2 and got_six.endswith("[Shot 1] The camera pushes in.")
    # a second hand-off adds nothing: the sections name <Video 1> already
    again = _run_js(tmp_path, {"plans": [], "prompts": [got_six], "fragment": fragment})["prompts"][0]
    assert again == got_six
    assert got_plain.startswith("She walks to the ferry.\nCamera: pans left.\nCamera: follows the camera path and timing of <Video 1>")
    assert got_empty == "Camera: follows the camera path and timing of <Video 1>, the camera-movement reference."
