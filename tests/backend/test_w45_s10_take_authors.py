"""Lane w45-s10 item 4: voice and music takes (and the Audio jobs) record who started them; never contacts ComfyUI.

Seen in the 1.1.2 agent probe: both voice takes Hermes made read ``by: artist`` in Jobs and Media, and every music
row was set to ``artist`` unconditionally. The author is the in-process caller (agent_tools sets _FILM_CALLER), never a
body field: a page request that sends by "hermes" stays the artist's (the HER-101 rule).
"""
from __future__ import annotations

import asyncio
import time

from tests.backend.test_voice_routes import _cast, api  # noqa: F401 - shared fixture
from tests.backend.test_voice_routes import env as voice_env  # noqa: F401
from tests.backend.test_w16_mus_routes import env as music_env  # noqa: F401


def _scope(env):
    return "film_owner:" + env.ref["project_id"]


def _authors(env, ids):
    jobs = env.call("continuo_jobs_list", schema="studio.jobs-list/1", owner_scope=_scope(env), limit=100)["data"]["jobs"]
    by_jobs = {j["job_id"]: j.get("by") for j in jobs if j["job_id"] in ids}
    feed = env.call("continuo_media_feed", schema="studio.media-feed/1", owner_scope=_scope(env), kind="audio")["data"]["items"]
    by_media = {i["item_id"]: i.get("by") for i in feed if i["item_id"] in ids}
    return by_jobs, by_media


def _page(env, coroutine):
    token = env.api._FILM_CALLER.set("artist")
    try:
        return asyncio.run(coroutine)
    finally:
        env.api._FILM_CALLER.reset(token)


def _voice_take_ids(env, line):
    env.settle()
    takes = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
    return [t["studio_job_id"] for t in takes if t.get("studio_job_id")]


def test_a_voice_take_hermes_started_reads_hermes_in_jobs_and_media(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=2, values={"seed": 5})
    assert out["ok"], out
    ids = _voice_take_ids(env, line)
    assert len(ids) == 2, ids
    by_jobs, by_media = _authors(env, ids)
    assert set(by_jobs.values()) == {"hermes"} and len(by_jobs) == 2, by_jobs
    assert set(by_media.values()) == {"hermes"} and len(by_media) == 2, by_media


def test_a_page_voice_take_that_claims_hermes_stays_the_artists(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    request = env.api.VoiceGenerateRequest(project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1,
                                           values={"seed": 9}, by="hermes")
    answer = _page(env, env.api.voice_generate(request))
    assert not (isinstance(answer, dict) and answer.get("error")), answer
    ids = _voice_take_ids(env, line)
    by_jobs, by_media = _authors(env, ids)
    assert by_jobs and set(by_jobs.values()) == {"artist"}, by_jobs
    assert by_media and set(by_media.values()) == {"artist"}, by_media


def _music_ids(env, take_ids):
    env.settle()
    takes = env.call("continuo_music_gen_takes", project_ref=env.ref, take_ids=take_ids)["data"]["takes"]
    return [t["studio_job_id"] for t in takes if t.get("studio_job_id")]


def test_a_music_take_hermes_started_reads_hermes_in_jobs_and_media(music_env):  # noqa: F811
    env = music_env
    out = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1",
                   values={"prompt": "Calm guitar", "length": 5, "bpm": 96, "key": "D minor"})
    assert out["ok"] and out["data"]["by"] == "hermes", out
    ids = _music_ids(env, [t["take_id"] for t in out["data"]["takes"]])
    assert len(ids) == 1, ids
    by_jobs, by_media = _authors(env, ids)
    assert by_jobs == {ids[0]: "hermes"}, by_jobs
    assert by_media == {ids[0]: "hermes"}, by_media


def test_a_page_music_take_stays_the_artists(music_env):  # noqa: F811
    """w45-s11 item 5 (cold review of s10: the music page test sent no forged ``by``): the page's own HTTP route is posted
    a body that claims ``by: "hermes"``, at the top level and inside ``values``; neither makes a Hermes take."""
    import httpx
    from fastapi import FastAPI
    env = music_env
    app = FastAPI(); app.include_router(env.api.router)
    values = {"prompt": "Calm guitar", "length": 5, "bpm": 96, "key": "D minor"}

    async def post(body):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
            return await client.post("/music/gen/generate", json=body)

    def page_post(body):
        token = env.api._FILM_CALLER.set("artist")
        try:
            return asyncio.run(post(body))
        finally:
            env.api._FILM_CALLER.reset(token)
    before = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
    forged = page_post({"project_ref": env.ref, "target_id": "sa3-small-music-v1", "values": values, "by": "hermes"})
    assert forged.status_code == 422, forged.text  # the request model has no author field: the claim is refused
    assert env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"] == before, "a refused claim makes no take"
    inside = page_post({"project_ref": env.ref, "target_id": "sa3-small-music-v1", "values": {**values, "by": "hermes"}})
    assert inside.status_code == 422 and inside.json()["error"]["code"] == "unknown_setting", inside.text  # no setting "by"
    assert env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"] == before, "a refused claim makes no take"
    plain = page_post({"project_ref": env.ref, "target_id": "sa3-small-music-v1", "values": values})
    assert plain.status_code == 200 and plain.json()["by"] == "artist", plain.text
    ids = _music_ids(env, [t["take_id"] for t in plain.json()["takes"]])
    by_jobs, by_media = _authors(env, ids)
    assert by_jobs == {ids[0]: "artist"} and by_media == {ids[0]: "artist"}, (by_jobs, by_media)


def test_audio_rows_in_the_jobs_list_carry_the_author_that_started_them(music_env):  # noqa: F811
    env = music_env
    api_ = env.api
    for table_name, prefix in (("_AUDIO_STEMS_JOBS", "stm_"), ("_MUSIC_JOBS", "man_"), ("_SONG_MAP_JOBS", "smap_"), ("_SUBTITLES_JOBS", "subtx_")):
        table = getattr(api_, table_name)
        hermes_id, artist_id = prefix + "a" * 32, prefix + "b" * 32
        table[hermes_id] = {"job_id": hermes_id, "status": "running", "state": "running", "progress": 0.1, "started": time.time(), "by": "hermes"}
        table[artist_id] = {"job_id": artist_id, "status": "running", "state": "running", "progress": 0.1, "started": time.time()}
        try:
            rows = {j["job_id"]: j["by"] for j in env.call("continuo_jobs_list", schema="studio.jobs-list/1", owner_scope=_scope(env), limit=100)["data"]["jobs"]
                    if j["job_id"] in (hermes_id, artist_id)}
        finally:
            table.pop(hermes_id, None); table.pop(artist_id, None)
        assert rows == {hermes_id: "hermes", artist_id: "artist"}, (table_name, rows)


def test_every_audio_job_start_records_its_caller():
    """Each audio job table row is created with by = the caller (read in the route's thread, never from the body)."""
    from tests.backend.helpers import repository_root
    root = repository_root() / "backend/film-suite/dashboard/routes"
    for relative, marker in (("audio/stems_1.py", '"job_id": f"stm_'), ("music/analysis_jobs_1.py", '"job_id": f"man_'),
                             ("music/song_map_1.py", '"job_id": f"smap_'), ("projects/subtitles_1.py", '"job_id": job_id, "state": "running"')):
        text = (root / relative).read_text(encoding="utf-8")
        for start in [i for i in range(len(text)) if text.startswith(marker, i)]:
            end = text.index("}\n", start)  # the end of the job's dict literal
            assert '"by": _film_caller()' in text[start:end], (relative, text[start:end])



def test_an_imported_take_hermes_made_reads_hermes(voice_env):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    out = env.call("continuo_voice_take_import", project_ref=env.ref, line_id=line["id"], path=str(env.refs / "Fisher_Ref.wav"),
                   source_roots=[str(env.refs)])
    assert out["ok"], out
    job = out["data"]["studio_job_id"]
    by_jobs, by_media = _authors(env, [job])
    assert by_jobs == {job: "hermes"} and by_media == {job: "hermes"}, (by_jobs, by_media)
