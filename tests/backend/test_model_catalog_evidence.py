"""Catalog truth: a pickable Image model is one that rendered for real through the Suite.

``model_evidence.v1.json`` holds one entry per variant / edit target from real
renders on the local ComfyUI (lane img-models).  The public
catalog offers a variant only with a rendered entry and its files present;
everything else has no ``suite_targets`` and ``availability="unavailable"``
with a plain reason.  On 924321d every catalog workflow said
``runnable`` / "Static checks only; inference has not been tested".
"""
import copy
import importlib.util
import json

import pytest

from tests.backend.helpers import repository_root

GEN = repository_root() / "backend/film-suite/dashboard/generation"
WORKFLOW_FAMILIES = {"qwen_image_2_1", "anima", "flux2_klein", "ideogram4", "moss_image", "flux3_klein", "krea2"}


@pytest.fixture(scope="module")
def mc():
    spec = importlib.util.spec_from_file_location("model_catalog_evidence_test", GEN / "model_catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def every_file(catalog):
    """A model-folder scan in which every catalog file is present."""
    found = {}
    for family in catalog["families"]:
        for variant in family["variants"]:
            for spec in variant["files"].values():
                found.setdefault(spec["folder"], {"names": []})["names"].extend(spec["names"])
    return found


def offered(public):
    """Image variants the picker may offer (video families belong to Shoot and are not judged here)."""
    return {(f["id"], v["id"]): v for f in public["families"] if f["kind"] == "image" for v in f["variants"] if v["suite_targets"]}


def test_evidence_file_names_every_offered_target_and_parses(mc):
    evidence = mc.load_evidence()
    assert evidence["schema"] == "studio.model-evidence/1"
    catalog = mc.load_catalog()
    wanted = {f"{f['id']}/{v['id']}" for f in catalog["families"] for v in f["variants"]
              if f["kind"] == "image" and (v["suite_targets"] or v.get("workflow")) and not f.get("provider_group")}
    # w6-gptimage: a subscription family is offered by its connection, never by render evidence.
    assert {f["id"] for f in catalog["families"] if f.get("provider_group")} == {"gpt_image"}
    assert not any(key.startswith("gpt_image/") for key in evidence["variants"])
    # Changed by w46-c: MiniMax-H3-Image is offered before its first render (w39-p2-open: no record is a reason, not a
    # withholding); its record comes with proof render R1. Exactly this one variant may lack a record.
    assert wanted - set(evidence["variants"]) <= {"minimax_h3_image/create"}, wanted - set(evidence["variants"])
    for key, entry in evidence["variants"].items():
        # Changed by w24-h3img: P-H3-Image rendered in lane w24-h3img; every other entry keeps the date of the img-models renders.
        assert entry["state"] == "rendered" and entry["seconds"] > 0 and entry["date"] == ("2026-11-07" if key.startswith("p_h3_image/") else "2026-10-21"), key
    assert set(evidence["edit_targets"]) == {"qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1",
                                             "flux3-klein-box-edit-v1",  # lane w2-imgbox: the Image Box target rendered
                                             "p-h3-image-lora-crop-edit-v1",  # Changed by w24-h3img: the P-H3-Image matrix
                                             "krea2-edit-kroma-v1", "krea2-edit-turbo-v1"}  # Changed by w24-krea: the Krea 2 Edit targets rendered (render study)


def test_projection_reads_evidence_rendered_targets_are_runnable_with_a_verified_note(mc):
    catalog = mc.load_catalog()
    public = mc.public_catalog(catalog, every_file(catalog), None, "2026-10-21T00:00:00Z")
    for family in public["families"]:
        for variant in family["variants"]:
            wf = variant.get("workflow")
            if wf and family["id"] in WORKFLOW_FAMILIES:
                assert wf["availability"] == "runnable", (family["id"], variant["id"], wf)
                assert wf["reason"].startswith("Rendered 2026-10-21 in ") and wf["reason"].endswith(" s")
                assert "Static checks only" not in wf["reason"]
                assert variant["suite_targets"] == [wf["target_id"]]
                assert variant["evidence"]["state"] == "rendered"


def test_unrendered_target_is_offered_with_the_fact_as_its_reason(mc):
    # Changed by w39-p2-open (maintainer review: no reason to protect him): was "unproven target is not runnable
    # and leaves the picker". A wired variant with its files and no render record is runnable; the reason says so.
    catalog = mc.load_catalog()
    evidence = mc.load_evidence()
    evidence = copy.deepcopy(evidence)
    evidence["variants"].pop("ideogram4/create")
    evidence["variants"].pop("krea2/raw")
    public = mc.public_catalog(catalog, every_file(catalog), None, "2026-10-21T00:00:00Z", evidence)
    ideogram = next(v for f in public["families"] if f["id"] == "ideogram4" for v in f["variants"] if v["id"] == "create")
    assert ideogram["workflow"]["availability"] == "runnable"
    assert ideogram["workflow"]["reason"] == "No render through the Suite on record" == mc.UNRENDERED
    assert ideogram["evidence"]["state"] == "unproven"
    assert ideogram["suite_targets"] == ["ideogram4-create-v1"]
    raw = next(v for f in public["families"] if f["id"] == "krea2" for v in f["variants"] if v["id"] == "raw")
    assert raw["suite_targets"] == ["krea2-turbo-t2i-create"] and raw["evidence"]["availability"] == "runnable"
    turbo = next(v for f in public["families"] if f["id"] == "krea2" for v in f["variants"] if v["id"] == "turbo")
    assert turbo["suite_targets"] == ["krea2-turbo-t2i-create"] and turbo["evidence"]["availability"] == "runnable"


def test_no_evidence_file_still_offers_every_wired_model(mc, tmp_path):
    # Changed by w39-p2-open: was "no evidence file means nothing is offered"; a missing record withholds nothing.
    catalog = mc.load_catalog()
    none = mc.load_evidence(tmp_path / "absent.json")
    public = mc.public_catalog(catalog, every_file(catalog), None, "2026-10-21T00:00:00Z", none)
    full = mc.public_catalog(catalog, every_file(catalog), None, "2026-10-21T00:00:00Z")
    assert set(offered(public)) == set(offered(full)) and offered(public)
    assert all(v["evidence"]["reason"] == mc.UNRENDERED for k, v in offered(public).items() if k[0] != "gpt_image")


def test_failed_render_and_missing_files_say_why(mc):
    catalog = mc.load_catalog()
    evidence = copy.deepcopy(mc.load_evidence())
    evidence["variants"]["moss_image/sft"] = {"state": "failed", "date": "2026-10-21", "error": "out of memory"}
    found = every_file(catalog)
    anima_files = next(v for f in catalog["families"] if f["id"] == "anima" for v in f["variants"] if v["id"] == "create")["files"]["diffusion_model"]["names"]
    found["diffusion_models"]["names"] = [n for n in found["diffusion_models"]["names"] if n not in anima_files]
    public = mc.public_catalog(catalog, found, None, "2026-10-21T00:00:00Z", evidence)
    moss = next(v for f in public["families"] if f["id"] == "moss_image" for v in f["variants"])
    assert moss["workflow"]["availability"] == "unavailable" and moss["workflow"]["reason"] == "Fails in the image engine: out of memory"
    anima = next(v for f in public["families"] if f["id"] == "anima" for v in f["variants"] if v["id"] == "create")
    assert anima["workflow"]["availability"] == "unavailable"
    assert anima["workflow"]["reason"].startswith("Missing model files: anima-turbo-v1.1.safetensors")
    assert anima["suite_targets"] == []


@pytest.mark.parametrize("mutate", [
    lambda e: e["variants"]["anima/create"].update(state="maybe"),
    lambda e: e["variants"]["anima/create"].update(date="yesterday"),
    lambda e: e["variants"]["anima/create"].update(extra=1),
    lambda e: e["variants"]["anima/create"].update(state="failed"),  # failed needs an error
    lambda e: e["edit_targets"]["flux2-klein-9b-kv-edit-v1"]["operations"].update(paint="rendered"),
    lambda e: e.update(schema="other"),
])
def test_tampered_evidence_proves_nothing(mc, tmp_path, mutate):
    raw = json.loads((GEN / "model_evidence.v1.json").read_text(encoding="utf-8"))
    mutate(raw)
    path = tmp_path / "evidence.json"
    path.write_text(json.dumps(raw), encoding="utf-8")
    assert mc.load_evidence(path)["variants"] == {}


def test_edit_operation_evidence_names_the_failed_operations(mc, tmp_path):
    evidence = mc.load_evidence()
    # lane w2-imgbox: FLUX.2 Klein Fill/Remove see the original crop and rendered for real
    for op in ("replace", "remove", "fill", "box"):
        assert mc.edit_target_evidence(evidence, "flux2-klein-9b-kv-edit-v1", op)["state"] == "rendered", op
    assert mc.edit_target_evidence(evidence, "flux3-klein-box-edit-v1", "box")["state"] == "rendered"
    raw = json.loads((GEN / "model_evidence.v1.json").read_text(encoding="utf-8"))
    raw["edit_targets"]["flux2-klein-9b-kv-edit-v1"]["operations"].update(remove="failed", fill="failed")
    path = tmp_path / "evidence.json"
    path.write_text(json.dumps(raw), encoding="utf-8")
    failed = mc.load_evidence(path)
    assert mc.edit_target_evidence(failed, "flux2-klein-9b-kv-edit-v1", "replace")["state"] == "rendered"
    for op in ("remove", "fill"):
        bad = mc.edit_target_evidence(failed, "flux2-klein-9b-kv-edit-v1", op)
        assert bad["state"] == "failed" and bad["reason"].startswith("Fails in the image engine: ")
    assert mc.edit_target_evidence(evidence, "qwen-image-2.1-edit-pe-v3", "remove")["state"] == "rendered"
    assert mc.edit_target_evidence(evidence, "unknown-edit", "remove")["state"] == "unproven"


def test_edit_capabilities_offer_only_operations_that_rendered(tmp_path):
    """The editor's model list (/image/edit/capabilities) follows the same evidence."""
    spec = importlib.util.spec_from_file_location("edit_contract_evidence_test", GEN / "image_edit_contract.py")
    contract = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(contract)
    # lane w2-imgbox: FLUX.2 Klein Fill/Remove rendered for real on the original crop, so they are offered;
    # a failed operation is still refused with its reason (an evidence copy that names them failed).
    # Changed by w24-edit: the Edit render matrix refuses FLUX.2 Klein Fill, Box and Outpaint and FLUX.3 Klein
    # Replace with their measured reasons; every other cell stays offered and verified, as exactly as before.
    # Changed by w24-edit2 (decision 4, "offered, not hidden"): those four cells are offered with the matrix reason as a
    # warning (and stay verified by their rendered evidence); every other cell stays offered without one.
    refused = {("flux2-klein", "fill"), ("flux2-klein", "box"), ("flux2-klein", "outpaint"), ("flux3-klein", "replace")}
    for op in ("remove", "replace", "restyle", "relight"):
        cap = contract.operation_capability("flux2-klein", None, op)
        assert cap["available"] is True and cap["verified"] == "2026-10-21", op
    for family in ("qwen-image-2.1", "flux3-klein", "flux2-klein"):
        for op in ("fill", "replace", "remove", "restyle", "outpaint", "relight") + (("box",) if family != "qwen-image-2.1" else ()):
            cap = contract.operation_capability(family, None, op)
            if (family, op) in refused:
                assert cap["available"] is True and cap["warning"].startswith("Edit render matrix: "), (family, op)
            else:
                assert cap["available"] is True and not cap.get("warning"), (family, op)
    # lane w3-gen (owner decision): Qwen is not offered for Box; it keeps its normal edit offers above.
    assert contract.operation_capability("qwen-image-2.1", None, "box")["available"] is False
    assert contract.operation_capability("flux3-klein", None, "box")["target_id"] == "flux3-klein-box-edit-v1"
    raw = json.loads((GEN / "model_evidence.v1.json").read_text(encoding="utf-8"))
    raw["edit_targets"]["flux2-klein-9b-kv-edit-v1"]["operations"].update(remove="failed", fill="failed")
    raw["edit_targets"].pop("flux3-klein-box-edit-v1")
    failed = tmp_path / "evidence.json"
    failed.write_text(json.dumps(raw), encoding="utf-8")
    contract._EVIDENCE_FILE = failed
    contract._capabilities_cache.clear()
    for op in ("remove",):  # Changed by w24-edit: Fill is refused by the matrix before evidence applies (asserted above)
        cap = contract.operation_capability("flux2-klein", None, op)
        assert cap["available"] is False
        assert cap["reason"] == "Fails in the image engine (2026-10-21): the grey area comes back unchanged"
    # Changed by w39-p2-open: was refused "Not proven"; without a render record the operation is offered with the fact.
    unrendered = contract.operation_capability("flux3-klein", None, "box")
    assert unrendered["available"] is True and unrendered["unrendered"] == "No render through the Suite on record"
    intent = contract.normalize_request({"operation": "box", "model": {"family": "flux3-klein"},
                                         "boxes": [{"id": "a", "intent": "remove", "desc": "a tower", "bbox": [10, 10, 40, 40]}]})
    assert "model_note: FLUX.3 Klein Edit: No render through the Suite on record" in intent["warnings"]
    with pytest.raises(contract.EditRequestError) as refused:
        contract.normalize_request({"operation": "remove", "model": {"family": "flux2-klein"}})
    assert refused.value.code == "edit_not_available" and "Fails in the image engine" in refused.value.message


def test_agent_catalog_reports_the_same_availability_as_the_picker(mc, monkeypatch):
    """P12: continuo_image_catalog.models == the /models/catalog projection the picker filters on."""
    from tests.backend.helpers import add_hermes_agent_to_sys_path
    add_hermes_agent_to_sys_path()
    spec = importlib.util.spec_from_file_location("film_suite_agent_evidence_test", repository_root() / "backend/film-suite/__init__.py",
                                                  submodule_search_locations=[str(repository_root() / "backend/film-suite")])
    agent = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(agent)
    catalog = mc.load_catalog()
    found = every_file(catalog)
    evidence = copy.deepcopy(mc.load_evidence())
    evidence["variants"].pop("moss_image/sft")
    real_spec = importlib.util.spec_from_file_location

    def patched(name, location, *a, **k):
        result = real_spec(name, location, *a, **k)
        if name == "film_suite_agent_model_catalog":
            loader = result.loader

            class Loader:
                def create_module(self, s):
                    return None

                def exec_module(self, module):
                    loader.exec_module(module)
                    module.build_public_catalog = lambda classes, readiness=None: module.public_catalog(module.load_catalog(), found, classes, "t", evidence, readiness=readiness)
            result.loader = Loader()
        return result

    monkeypatch.setattr(agent.importlib.util, "spec_from_file_location", patched)
    # Changed by w45-s1 item 2: the agent's availability is the engine's readiness answer (image_readiness), the same
    # the picker gets from /models/catalog; here an engine that can take every target, then one that does not answer.
    targets = [v["workflow"]["descriptor"]["target_id"] for f in catalog["families"] for v in f["variants"] if v.get("workflow")]
    ready = {t: {"ready": True, "state": "ready_static", "reason": "Ready on ComfyUI 0.45.0"} for t in targets}
    monkeypatch.setattr(agent, "_image_readiness_now", lambda: ready)
    rows = json.loads(agent._handle_image_catalog({}))["models"]
    public = mc.public_catalog(catalog, found, None, "t", evidence, readiness=ready)
    picker = {(f["id"], v["id"]) for f in public["families"] if f["kind"] == "image" for v in f["variants"] if v["suite_targets"]}
    assert {(r["family"], r["variant"]) for r in rows if r["availability"] == "runnable"} == picker
    moss = next(r for r in rows if r["family"] == "moss_image")
    # Changed by w39-p2-open: was unavailable "Not proven"; Hermes is offered it with the fact as the reason.
    assert moss["availability"] == "runnable" and moss["reason"] == "Ready on ComfyUI 0.45.0 · No render through the Suite on record"
    ideogram = next(r for r in rows if r["family"] == "ideogram4")
    assert ideogram["availability"] == "runnable" and ideogram["target_id"] == "ideogram4-create-v1"
    assert ideogram["reason"].startswith("Ready on ComfyUI 0.45.0 · Rendered 2026-10-21") and ideogram["proof"]["comfyui"] == "0.41.0"
    assert "C:/" not in json.dumps(rows)
    down = {t: {"ready": False, "state": "unreachable", "reason": "No ComfyUI answers at 127.0.0.1:8188"} for t in targets}
    monkeypatch.setattr(agent, "_image_readiness_now", lambda: down)
    rows = json.loads(agent._handle_image_catalog({}))["models"]
    # every catalog workflow target (the Krea 2 render-spec route krea2-turbo-t2i-create is not one: see w45-s1 report)
    local = [r for r in rows if r["target_id"] in targets and r["family"] != "gpt_image"]
    assert local and all(r["availability"] == "unavailable" and r["reason"] == "No ComfyUI answers at 127.0.0.1:8188" for r in local)
