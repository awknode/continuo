"""Lane w20-plan2 item B6 / contract 5: the camera clip. An explicit request (width, height, rational fps, frame count)
and the page's rendered normal-pass PNG frames -> a frame-exact H.264 mp4 in the project's media/ whose ffprobe facts
equal the request, plus a sidecar (kind camera_reference, sampling, normal convention, source revisions). Wrong sizes
are refused and nothing is kept."""
from __future__ import annotations

import base64
import io
import json

from PIL import Image

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SHOT = "sh-0000000a"


def _png(w, h, shade):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (128, 128, shade)).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _clip(api, env, **kw):  # noqa: F811
    request = api.PrevizClipRequest.model_validate({"project_ref": env.ref, "shot": SHOT, **kw})
    return api._previz_answer(lambda: api._previz_clip(request))


def test_clip_is_frame_exact_with_sidecar(api, env):  # noqa: F811
    frames = [_png(320, 180, 100 + i) for i in range(17)]
    out = _clip(api, env, width=320, height=180, fps_num=24000, fps_den=1001, frames=frames, sidecar={"instances": ["fig-0000000a"]})
    assert out["ok"], out
    assert out["probe"]["width"] == 320 and out["probe"]["height"] == 180 and out["probe"]["frames"] == 17
    # The clip is a Video reference clip (H3 takes only mp4), no longer a lossless FFV1 guide.
    assert out["probe"]["rate"] == "24000/1001" and out["probe"]["codec"] == "h264" and out["kind"] == "camera_reference"
    assert out["file"].startswith("media/") and out["file"].endswith(".mp4")
    meta = json.loads((env.directory / out["sidecar"]).read_text(encoding="utf-8"))
    assert meta["fps"] == {"num": 24000, "den": 1001} and meta["frames"] == 17 and meta["kind"] == "camera_reference"
    assert "end-inclusive" in meta["sampling"] and "+z toward the camera" in meta["normal_convention"]
    assert meta["instances"] == ["fig-0000000a"] and "previz_revision" in meta and "shot_plan_revision" in meta
    assert (env.directory / out["file"]).is_file()


def test_a_frame_of_the_wrong_size_is_refused(api, env):  # noqa: F811
    frames = [_png(320, 180, 1), _png(320, 182, 2)]
    out = _clip(api, env, width=320, height=180, fps_num=24, fps_den=1, frames=frames)
    assert out["ok"] is False and out["reason_code"] == "frame_size", out
    folder = env.directory / "media"
    assert not folder.exists() or not list(folder.glob("*.mp4")), "nothing kept"
    assert not list(env.directory.rglob("*.mkv")), "nothing kept"
    odd = _clip(api, env, width=321, height=180, fps_num=24, fps_den=1, frames=[_png(321, 180, 1)])
    assert odd["reason_code"] == "size_invalid", odd
