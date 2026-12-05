"""Record the page-live fixtures of section MediaControl from the REAL /media/control routes (scratch home of lane fs-ctrl)."""
import asyncio, json, os, sys
W = __import__("pathlib").Path(__file__).resolve().parents[3].as_posix()
sys.path.insert(0, W)
from tests.backend.helpers import load_repository_plugin_api
api = load_repository_plugin_api()
S = "film_owner:scratch"
R = lambda cls, **kw: getattr(api, cls)(schema="studio.control-layers/1", owner_scope=S, **kw)
B = lambda a: a if isinstance(a, dict) else json.loads(a.body)
INPUT = os.environ.get("COMFYUI_INPUT_DIR") or "C:/Users/artist/Documents/ComfyUI-Easy-Install/ComfyUI/input"
listed = B(asyncio.run(api.media_control_list(R("ControlListRequest"))))
job = B(asyncio.run(api.media_control_extract(R("ControlExtractRequest", path=INPUT + "/dancer-clip.mp4", approved_roots=[INPUT], layers=["pose", "camera"]))))
items = {(g["derived_from"], i["layer"]): i for g in listed["groups"] for i in g["items"]}
dancer = next(g for g in listed["groups"] if g["source_label"] == "dancer-clip.mp4")
take = next(g for g in listed["groups"] if g["derived_from"].startswith("studio:"))
pose = next(i for i in dancer["items"] if i["layer"] == "pose")
cam = next(i for i in take["items"] if i["layer"] == "camera")
use = {
    "camera": B(asyncio.run(api.media_control_use(R("ControlUseRequest", item_id=cam["item_id"], use="camera")))),
    "guide_no_project": B(asyncio.run(api.media_control_use(R("ControlUseRequest", item_id=pose["item_id"], use="motion_guide")))),
}
# The same route in a project scope (its layers live in <project>/media/control): the store is the same folder here.
store = api._control_store(S)
api._media_marks_project = lambda scope: "prj_" + "0" * 32
api._control_store = lambda scope: store
use["guide_project"] = B(asyncio.run(api.media_control_use(R("ControlUseRequest", item_id=pose["item_id"], use="motion_guide"))))
out = {"recorded_from": "POST /media/control/list | extract | use, lane fs-ctrl scratch home, live ComfyUI layers of 2026-10-21", "list": listed, "extract_cached": job, "use": use}
json.dump(out, open(W + "/checks/fixtures/media-control/route.json", "w", encoding="utf-8", newline="\n"), indent=1)
print(listed["count"], job["state"], {k: (v.get("error") or v.get("use")) for k, v in use.items()})
