"""Check before render + render queue (lane w2-cutdel item 4), through the agent tools.

Real files (support.make_sources): the cut-mixed cut holds a 48 fps take on its 24 fps timeline (c_b1)
and a 24 fps overlay; a phone-like variable-frame-rate clip is made here with ffmpeg (alternating
frame durations) and swapped in. The check answers offline / rate_mismatch / variable_rate items with
clip ids and a fix; the queue renders strictly in start order, removes a waiting job (it never runs),
refuses to remove a running one and clears finished jobs; Deliver's routes are agent tools.
"""
from __future__ import annotations

import asyncio
import copy
import threading
import time

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401  (module fixture)

pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


def _check(env, body):
    keep = {k: v for k, v in body.items() if k in {"project_ref", "document", "sources", "music", "range", "timeline_id"}}
    out = _call(env, "continuo_timeline_export_check", keep)
    assert out["http_status"] == 200, out
    return out["data"]


def test_check_tools_are_declared_with_their_routes(env):
    rows = {name: path for name, _method, path, _d in env["tools"].ROUTE_TOOLS}
    assert rows["continuo_timeline_export_check"] == "/projects/timeline/export/check"
    assert rows["continuo_timeline_export_queue"] == "/projects/timeline/export/queue"
    schemas = env["tools"].schemas_for(env["api"])
    assert set(schemas["continuo_timeline_export_queue"]["parameters"]["properties"]["action"]["enum"]) == {"list", "remove", "clear_finished", "again"}  # p12-cut (CUT-006): again renders a stored job
    assert "loudness" in schemas["continuo_timeline_export"]["parameters"]["properties"]
    quality = schemas["continuo_timeline_export"]["parameters"]["properties"]["quality"]
    assert set(quality["enum"]) == {"review", "lossless", "prores_proxy", "prores_lt", "prores_422", "prores_422hq", "prores_4444", "prores_4444xq", "dnxhr_hqx"}  # w14-dlv (BCK-036): the six ProRes profiles


def test_check_names_the_48_fps_take_and_passes(env):
    answer = _check(env, env["body"])
    assert answer["schema"] == "studio.timeline-export-check/1"
    assert answer["ok"] is True and answer["blocking"] == 0
    rate = [item for item in answer["items"] if item["code"] == "rate_mismatch"]
    assert len(rate) == 1 and rate[0]["clips"] == ["c_b1"] and rate[0]["source_rate"] == {"num": 48, "den": 1}
    assert rate[0]["severity"] == "warn" and "48 fps on a 24 fps cut" in rate[0]["message"] and "50 %" in rate[0]["hint"]
    assert str(env["directory"]) not in str(answer) and str(env["media"]) not in str(answer)


def test_check_blocks_offline_sources_with_clip_ids_and_locate(env, tmp_path):
    body = copy.deepcopy(env["body"])
    body["sources"]["take_a24"] = str(env["media"] / "moved away.mp4")
    del body["music"]  # the song lane is offline too
    body["music"] = {}
    answer = _check(env, body)
    assert answer["ok"] is False and answer["blocking"] == 1
    offline = answer["items"][0]
    assert offline["code"] == "offline" and offline["severity"] == "block" and offline["fix"] == "locate"
    assert offline["clips"] == ["c_a1", "c_a2", "M1"]
    assert offline["message"] == "Offline: 2 picture clips, 1 music."
    # The same cut is refused by the export itself: the check tells the truth before rendering.
    refused = _call(env, "continuo_timeline_export", {**body, "kind": "edl"})
    assert refused["data"]["error"]["code"] == "source_offline"


def test_check_range_only_counts_clips_inside(env):
    body = copy.deepcopy(env["body"])
    body["sources"]["take_a24"] = str(env["media"] / "gone.mp4")
    answer = _check(env, {**body, "range": {"in_frame": 30, "out_frame": 50}})  # c_b1 only (30..49)
    # Changed by w25-cutfix (CUT-182): the offline clip outside the range no longer blocks AND is no longer silent: it is
    # named as the warning offline_outside (Deliver never reads "All N sources online" while a source of the cut is gone).
    assert answer["ok"] is True and [i["code"] for i in answer["items"]] == ["offline_outside", "rate_mismatch"]
    assert [i["severity"] for i in answer["items"] if i["code"] == "offline_outside"] == ["warn"]


def test_check_names_variable_frame_rate_sources(env):
    vfr = env["media"] / "phone vfr.mp4"
    # 60 frames whose durations alternate 1/20 s and 1/30 s: avg 24 fps, r_frame_rate 60 -> variable.
    support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=640x352:r=60", "-frames:v", "150",
                "-vf", "select='not(mod(n\\,5))+eq(mod(n\\,5)\\,3)',setpts='N/24/TB+if(mod(N\\,2)\\,0.004\\,0)/TB'",
                "-fps_mode", "vfr", "-c:v", "libx264", "-qp", "0", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(vfr))
    info = support.submodule("resolver").probe_source(FFPROBE, vfr)
    assert info.vfr is True, info
    body = copy.deepcopy(env["body"])
    body["sources"]["phone"] = str(vfr)

    def swap(timeline):
        clip = timeline["tracks"][0]["items"][4]  # c_a2
        clip["source"] = {"kind": "media", "ref": "phone"}
        clip["source_rate"] = {"num": info.rate.numerator, "den": info.rate.denominator}
        clip["source_in_frame"] = 0
        clip["media_info"] = {"frames": info.frames, "width": 640, "height": 352, "has_audio": False}
    body["document"] = support.mutate(body["document"], swap)
    answer = _check(env, body)
    vfr_items = [item for item in answer["items"] if item["code"] == "variable_rate"]
    assert len(vfr_items) == 1 and vfr_items[0]["clips"] == ["c_a2"] and vfr_items[0]["severity"] == "warn"
    assert answer["ok"] is True


def test_check_blocks_a_cut_the_export_would_refuse(env):
    body = copy.deepcopy(env["body"])

    def too_long(timeline):
        timeline["tracks"][0]["items"][0]["duration_frames"] = 500  # past the end of take_a24 (100 frames)
    body["document"] = support.mutate(body["document"], too_long)
    answer = _check(env, body)
    assert answer["ok"] is False and answer["items"][0]["code"] == "invalid" and "c_a1" in answer["items"][0]["message"]


def _queue(env, **extra):
    out = _call(env, "continuo_timeline_export_queue", {"project_ref": {"project_id": env["project_id"]}, **extra})
    return out


def test_queue_runs_in_order_removes_waiting_and_clears_finished(env):
    jobs = env["api"]._timeline_export_jobs()
    jobs.clear_finished()
    release = threading.Event()
    order: list[int] = []

    def work(n):
        def run(progress, cancelled):
            if n == 1:
                release.wait(20)
            order.append(n)
            return {"n": n}
        return run

    started = [jobs.start(f"queue-{n}-{time.time()}", "film", work(n), label=f"Cut · film · {n}", project_id=env["project_id"])
               for n in range(1, 6)]
    numbers = [s["number"] for s in started]
    assert numbers == sorted(numbers) and len(set(numbers)) == 5
    time.sleep(0.3)
    listed = _queue(env)["data"]
    rows = [row for row in listed["jobs"] if row["job_id"] in {s["job_id"] for s in started}]
    assert [row["state"] for row in rows] == ["running", "waiting", "waiting", "waiting", "waiting"]
    assert [row["position"] for row in rows] == [None, 1, 2, 3, 4]
    assert listed["running"] == started[0]["job_id"] and rows[2]["label"] == "Cut · film · 3"
    # Remove the third (waiting): it leaves the list and never runs; a running one is refused.
    removed = _queue(env, action="remove", job_id=started[2]["job_id"])["data"]
    assert removed["removed"] == [started[2]["job_id"]] and started[2]["job_id"] not in [r["job_id"] for r in removed["jobs"]]
    refused = _queue(env, action="remove", job_id=started[0]["job_id"])["data"]
    assert refused["error"]["code"] == "not_waiting"
    unknown = _queue(env, action="remove", job_id="tlexp_" + "f" * 32)
    assert unknown["http_status"] == 404
    after = [row for row in _queue(env)["data"]["jobs"] if row["state"] == "waiting"]
    assert [row["position"] for row in after if row["job_id"] in {s["job_id"] for s in started}] == [1, 2, 3]
    release.set()
    for state in (started[0], started[1], started[3], started[4]):
        asyncio.run(jobs.wait(state["job_id"], 20000))
    assert order == [1, 2, 4, 5]
    cleared = _queue(env, action="clear_finished")["data"]
    assert set(cleared["cleared"]) >= {started[n]["job_id"] for n in (0, 1, 3, 4)}
    assert not [row for row in cleared["jobs"] if row["job_id"] in {s["job_id"] for s in started}]


def test_queue_order_holds_under_contention():
    """Twenty jobs started back to back run 1..20 in order (a lock would let any waiter win)."""
    jobs = support.submodule("export_jobs").ExportJobs()
    order: list[int] = []
    states = [jobs.start(f"k{n}", "edl", (lambda n: lambda p, c: (time.sleep(0.005), order.append(n), {})[2])(n)) for n in range(20)]
    for state in states:
        asyncio.run(jobs.wait(state["job_id"], 20000))
    assert order == list(range(20))


def test_a_real_export_shows_in_the_queue_with_its_number(env):
    _call(env, "continuo_timeline_export_queue", {"project_ref": {"project_id": env["project_id"]}, "action": "clear_finished"})
    body = copy.deepcopy(env["body"])
    body["document"]["state"]["timelines"][0]["name"] = "Queued master"
    state = _finish(env, _call(env, "continuo_timeline_export", {**body, "kind": "film", "quality": "prores_422hq",
                                                                    "loudness": {"target_lufs": -23, "ceiling_dbtp": -1.0}})["data"])
    assert state["state"] == "done", state
    assert state["result"]["master"]["profile"] == "HQ" and state["result"]["audio"]["loudness"]["after"]["true_peak_dbtp"] <= -1.0
    assert abs(state["result"]["audio"]["loudness"]["after"]["integrated_lufs"] + 23) <= 0.5
    rows = _queue(env)["data"]["jobs"]
    row = next(r for r in rows if r["job_id"] == state["job_id"])
    assert row["state"] == "done" and row["number"] == state["number"] and row["label"] == "Queued master · film · prores_422hq"
    assert str(env["directory"]) not in str(rows)
