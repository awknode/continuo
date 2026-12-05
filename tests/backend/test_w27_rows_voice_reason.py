"""w27-rows item 6 (P3 VOICE-1): a free-text OmniVoice design description fails with a clear reason, on the take and
in Jobs.

Owner's evidence: an OmniVoice design voice with a free-text description failed with the raw engine text
"Unsupported instruct items found in ..." and its Jobs row read "Unknown generation error". OmniVoice's voice design
reads a fixed vocabulary (gender, age, pitch, accent ...). The take and its Jobs row now name that, with examples.
"""
from __future__ import annotations

from tests.backend.test_voice_routes import FFMPEG, FFPROBE, api, env  # noqa: F401 - shared fixture


def _design_line(env):
    state = env.call("continuo_voice_state_read", project_ref=env.ref)["data"]
    voice = {"id": "voice_0123456789ab", "name": "Narrator", "source": "description", "clip": None, "words": "",
             "description": "a weary old sea captain who has seen too much", "seed": None, "profile": {}}
    line = {"id": "line_0123456789ab", "character": "Narrator", "text": "The tide is turning.", "direction": ""}
    body = {"voices": [voice], "characters": {"Narrator": voice["id"]}, "lines": [line], "takes": {}}
    written = env.call("continuo_voice_state_write", project_ref=env.ref, expected_revision=state["revision"], state=body)
    assert written["ok"], written
    return line


def test_a_free_text_design_description_names_the_words_the_model_takes(env):
    line = _design_line(env)
    raw = "Unsupported instruct items found in 'a weary old sea captain who has seen too much'. Supported: male, female, ..."
    history = env.engine.history

    def failing(prompt_id):
        return {"status": {"status_str": "error", "messages": [["execution_error", {"exception_message": raw}]]}}

    env.engine.history = failing
    try:
        out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="omnivoice-design-v1", count=1)
        assert out["ok"], out
        env.settle()
    finally:
        env.engine.history = history
    (take,) = env.call("continuo_voice_takes", project_ref=env.ref)["data"]["takes"]
    assert take["state"] == "failed", take
    for word in ("gender", "age", "pitch", "accent"):
        assert word in take["error"], take["error"]
    assert "Unsupported instruct" not in take["error"]
    jobs = env.call("continuo_jobs_list", schema="studio.jobs-list/1", owner_scope=f"film_owner:{env.ref['project_id']}")["data"]
    assert "jobs" in jobs, jobs
    jobs = jobs["jobs"]
    row = next(j for j in jobs if j["job_id"] == take["studio_job_id"])
    assert row["error"] != "Unknown generation error" and "accent" in (row["error"] or ""), row
