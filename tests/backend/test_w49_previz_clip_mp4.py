"""The Previz clip is a Video-ready mp4 in the project's media/ (decision 4: only the mp4 is written).

H3 takes only .mp4 reference clips, and the submit reads only the project's approved folders plus its own output/
and media/. So the clip the Previz renders is an H.264 mp4 (yuv420p) in media/, frame-exact (ffprobe of the written
file = the request), with a sidecar that names the pass and the prompt lines for <Video 1>. The route announces
media.changed so Media lists the clip at once. No lossless .mkv and nothing in exports/previz is written.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
from pathlib import Path
from unittest import mock

from PIL import Image

from tests.backend.test_timeline_routes import api, env  # noqa: F401

SHOT = "sh-0000000b"


def _png(w, h, shade):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (128, 128, shade)).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _clip(api, env, **kw):  # noqa: F811
    request = api.PrevizClipRequest.model_validate({"project_ref": env.ref, "shot": SHOT, **kw})
    return api._previz_answer(lambda: api._previz_clip(request))


def test_the_clip_is_an_h264_mp4_in_media_with_the_prompt_lines(api, env):  # noqa: F811
    out = _clip(api, env, width=320, height=180, fps_num=24, fps_den=1, frames=[_png(320, 180, 60 + 4 * i) for i in range(29)])
    assert out["ok"], out
    path = Path(out["path"])
    assert path.suffix == ".mp4" and path.parent == env.directory / "media" and path.is_file()
    assert out["file"] == f"media/{path.name}"
    assert out["probe"]["codec"] == "h264" and out["probe"]["pix_fmt"] == "yuv420p"
    assert (out["probe"]["width"], out["probe"]["height"], out["probe"]["frames"], out["probe"]["rate"]) == (320, 180, 29, "24/1")
    assert out["kind"] == "camera_reference" and out["pass"] == "normal"
    fragment = out["prompt_fragment"]
    assert fragment["definition"].startswith("<Video 1> is the camera-movement reference for [Shot 1]")
    assert "weak_reference" in fragment["retention"] and fragment["retention"].startswith("<Video 1>")
    meta = json.loads((env.directory / out["sidecar"]).read_text(encoding="utf-8"))
    assert meta["pass"] == "normal" and meta["prompt_fragment"] == fragment and meta["file"] == path.name
    # decision 4: only the mp4 (no lossless master, nothing under exports/previz)
    assert not list(env.directory.rglob("*.mkv")) and not (env.directory / "exports" / "previz").exists()


def test_the_clip_is_a_reference_clip_the_submit_and_h3_accept(api, env):  # noqa: F811
    out = _clip(api, env, width=320, height=180, fps_num=24, fps_den=1, frames=[_png(320, 180, 90)] * 5)
    assert out["ok"], out
    ref = api.ProjectReference.model_validate(env.ref)
    roots = api._request_roots([], ref)
    assert api.resolve_approved_path(out["path"], list(roots)) == Path(out["path"])
    args = {"prompt": "A pier at dusk", "duration_seconds": 5, "seed": 7, "aspect_ratio": "16:9 (Widescreen)",
            "megapixels": 0.5, "steps": 12, "sampler_name": "er_sde", "scheduler": "beta", "reference_videos": [out["path"]]}
    plan = api._h3c_module.validate_args(api._h3c_module.REFERENCES_TARGET_ID, args)
    assert plan["reference_videos"] == [out["path"]]


def test_the_clip_route_announces_media_changed(api, env):  # noqa: F811
    seen = []
    request = api.PrevizClipRequest.model_validate({"project_ref": env.ref, "shot": SHOT, "width": 64, "height": 36,
                                                     "fps_num": 24, "fps_den": 1, "frames": [_png(64, 36, 30)] * 5})
    # The route itself (only the renderer calls it: it alone has the frames, so there is no agent tool for it).
    with mock.patch.object(api.film_events, "media_changed", side_effect=seen.append):
        out = asyncio.run(api.projects_previz_clip(request))
    assert out["ok"], out
    assert seen == ["film_owner:" + env.ref["project_id"]]


def test_the_answer_names_every_previz_blockout_clip_in_media(api, env):  # noqa: F811
    """The page tells an earlier Previz blockout from a clip of the artist's own by the sidecar the encode writes beside
    every blockout (kind camera_reference), never by its file name: the answer lists those clips of the project's media/."""
    first = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=[_png(64, 36, 10)] * 5)
    media = env.directory / "media"
    (media / "own-take.mp4").write_bytes(b"not a blockout")
    (media / "graded.mp4").write_bytes(b"not a blockout either")
    (media / "graded.json").write_text(json.dumps({"kind": "grade", "file": "graded.mp4"}), encoding="utf-8")
    (media / "gone.json").write_text(json.dumps({"schema": "studio.previz-guide/1", "kind": "camera_reference", "file": "gone.mp4"}), encoding="utf-8")
    second = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=[_png(64, 36, 200)] * 7)
    assert first["ok"] and second["ok"], (first, second)
    assert sorted(second["camera_references"]) == sorted([first["path"], second["path"]])


def _encodes(api):  # noqa: F811
    """Count the ffmpeg encodes the clip module starts (ffprobe calls pass through)."""
    module = api._planning_module("previz_clip")
    real = module.subprocess.run
    seen = []

    def run(cmd, *a, **kw):
        if "-c:v" in cmd:
            seen.append(cmd)
        return real(cmd, *a, **kw)
    return seen, mock.patch.object(module.subprocess, "run", side_effect=run)


def test_the_same_frames_give_the_same_file_and_are_encoded_once(api, env):  # noqa: F811
    frames = [_png(64, 36, 40 + 9 * i) for i in range(9)]
    seen, patch = _encodes(api)
    with patch:
        first = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=frames, sidecar={"camera": {"lens_mm": 24}})
        second = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=list(frames), sidecar={"camera": {"lens_mm": 24}})
    assert first["ok"] and second["ok"], (first, second)
    assert second["path"] == first["path"] and second["sidecar"] == first["sidecar"]
    assert len(seen) == 1, "the second request finds the clip and encodes nothing"
    assert first["reused"] is False and second["reused"] is True
    assert second["probe"] == first["probe"]
    media = env.directory / "media"
    assert sorted(p.name for p in media.iterdir()) == sorted([Path(first["path"]).name, Path(first["sidecar"]).name])


def test_another_camera_length_size_or_rate_is_another_file(api, env):  # noqa: F811
    base = [_png(64, 36, 40 + 9 * i) for i in range(9)]
    out = [_clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=base),
           _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=[_png(64, 36, 41 + 9 * i) for i in range(9)]),  # another camera move
           _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=base[:7]),  # another length
           _clip(api, env, width=96, height=54, fps_num=24, fps_den=1, frames=[_png(96, 54, 40 + 9 * i) for i in range(9)]),  # another size
           _clip(api, env, width=64, height=36, fps_num=25, fps_den=1, frames=base)]  # another rate
    assert all(o["ok"] for o in out), out
    assert len({o["path"] for o in out}) == 5
    assert len(list((env.directory / "media").glob("*.mp4"))) == 5


def test_a_file_that_does_not_probe_as_the_request_is_encoded_again(api, env):  # noqa: F811
    """A file under the clip's name that is not what the request describes (cut short, another size, not a video) is not
    trusted: the clip is encoded again in its place and probed; the sidecar describes the new file."""
    frames = [_png(64, 36, 40 + 9 * i) for i in range(9)]
    first = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=frames)
    target = Path(first["path"])
    good = target.read_bytes()
    for bad in (b"not a video", good[: len(good) // 3]):
        target.write_bytes(bad)
        seen, patch = _encodes(api)
        with patch:
            again = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=frames, sidecar={"camera": {"lens_mm": 35}})
        assert again["ok"] and again["path"] == first["path"] and again["reused"] is False and len(seen) == 1, again
        assert (again["probe"]["width"], again["probe"]["height"], again["probe"]["frames"], again["probe"]["rate"]) == (64, 36, 9, "24/1")
        meta = json.loads((env.directory / again["sidecar"]).read_text(encoding="utf-8"))
        assert meta["file"] == target.name and meta["frames"] == 9 and meta["camera"] == {"lens_mm": 35}
    assert sorted(p.name for p in (env.directory / "media").iterdir()) == sorted([target.name, Path(first["sidecar"]).name]), "no stray file"


def test_the_sidecar_tells_the_truth_for_the_file_after_a_reuse(api, env):  # noqa: F811
    """The same frames from a later Previz revision: the file is the same, the sidecar names the revisions of the request
    that last asked for it and the content key the name is made of."""
    frames = [_png(64, 36, 40 + 9 * i) for i in range(9)]
    _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=frames, sidecar={"instances": ["fig-0000000a"]})
    again = _clip(api, env, width=64, height=36, fps_num=24, fps_den=1, frames=frames, sidecar={"instances": ["fig-0000000b"]})
    meta = json.loads((env.directory / again["sidecar"]).read_text(encoding="utf-8"))
    assert again["reused"] is True and meta["instances"] == ["fig-0000000b"] and meta["file"] == Path(again["path"]).name
    assert meta["frames"] == 9 and meta["fps"] == {"num": 24, "den": 1} and meta["width"] == 64 and meta["height"] == 36
    assert Path(again["path"]).stem.endswith(meta["content_sha256"][:8])
