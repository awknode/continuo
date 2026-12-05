"""Image Box (lane w2-imgbox): boxes with an intent, FLUX.3 Klein reads them, other models get a mask.

- compile: the NKD rule set exactly (one sentence per box the prompt does not name as <id>,
  "In <ref_image_0>, ..." and "Keep everything else ..." once each, BFL rows {id, from, src_bbox,
  tgt_bbox, desc}, [x, y, w, h] source pixels -> [t, l, b, r] on 0..1000 of the crop)
- request identity: the boxes are part of the edit snapshot (another box = another snapshot hash)
- the pinned NKD workflow (hash, shape, three declared pointers), Box -> mask (feather, Keep cut
  out, Move refused with the reason), Find on a fake engine, FLUX.2 Klein Fill/Remove on the
  original crop, routes on a real composition root
"""
from __future__ import annotations

import asyncio
import base64
import copy
import hashlib
import io
import json
import secrets
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import SCOPE, FakeEngine, Modules, _picture, _png_l, _png_rgb

BOX = "flux3-klein-box-edit-v1"
KLEIN2 = "flux2-klein-9b-kv-edit-v1"
TOWER = {"id": "tower", "intent": "remove", "desc": "lighthouse tower", "bbox": [605, 90, 165, 462]}
HOUSE = {"id": "house", "intent": "keep", "desc": "keeper's house", "bbox": [680, 355, 240, 197]}
FRAME = [0, 0, 1024, 1024]


def _box_mod():
    return Modules.load()._edit_contract_module().box_module()


class CompileTests(unittest.TestCase):
    """The prompt and BFL compile, exact strings (NKD box_prompt._emit, edit shape)."""

    def test_the_borrowed_box_prompt_code_names_its_mit_source_version(self) -> None:
        # BCK-237: NKD Klein Tools is GPL-3.0 since 1.13.3 (fd1dd416); the code here follows the MIT version 1.13.2.
        doc = _box_mod().__doc__
        for fact in ("ComfyUI-NKD-Klein-Tools 1.13.2", "a9cc507b", "MIT", "GPL-3.0", "fd1dd416", "_emit"):
            self.assertIn(fact, doc)
        notices = (repository_root() / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
        self.assertIn("ComfyUI-NKD-Klein-Tools", notices)
        self.assertIn("a9cc507b", notices)

    @classmethod
    def setUpClass(cls) -> None:
        cls.b = _box_mod()

    def test_coordinates_are_nkd_top_left_bottom_right_on_the_crop(self) -> None:
        self.assertEqual(self.b.to_grid([605, 90, 165, 462], FRAME), [88, 591, 539, 752])
        # on a crop the boxes are measured from the crop's corner and scaled to its size
        self.assertEqual(self.b.to_grid([605, 90, 165, 462], [431, 41, 512, 560]), [88, 340, 912, 662])
        # clipped to the frame like NKD _px_box
        self.assertEqual(self.b.to_grid([0, 0, 100, 100], [50, 50, 200, 200]), [0, 0, 250, 250])
        with self.assertRaises(self.b.BoxError):
            self.b.to_grid([0, 0, 10, 10], [500, 500, 100, 100])

    def test_one_sentence_per_unnamed_box_with_the_image_and_the_rest_protected(self) -> None:
        boxes = self.b.normalize_boxes([TOWER, HOUSE], (1024, 1024))
        out = self.b.compile_prompt("", boxes, FRAME)
        self.assertEqual(out["sentences"], [
            "In <ref_image_0>, remove the lighthouse tower <tower> completely and fill its place with the surrounding background.",
            "Keep the keeper's house <house> unchanged.",
            "Keep everything else in the image exactly unchanged."])
        self.assertEqual(out["rows"], [
            {"id": "tower", "from": "ref_image_0", "src_bbox": [88, 591, 539, 752], "tgt_bbox": None, "desc": "lighthouse tower"},
            {"id": "house", "from": "ref_image_0", "src_bbox": [347, 664, 539, 898], "tgt_bbox": [347, 664, 539, 898], "desc": "keeper's house"}])
        self.assertEqual(out["prompt"], " ".join(out["sentences"]) + " " + json.dumps(out["rows"], ensure_ascii=False))

    def test_every_intent_has_its_sentence_and_row(self) -> None:
        boxes = self.b.normalize_boxes([
            {"id": "boat", "intent": "add", "desc": "A small white sailing boat", "bbox": [100, 700, 200, 150]},
            {"id": "door", "intent": "change", "desc": "Paint the door red.", "bbox": [817, 471, 32, 72]},
            {"id": "tower", "intent": "move", "desc": "lighthouse", "bbox": [605, 90, 165, 462], "target_bbox": [300, 90, 165, 462]},
            {"id": "house", "intent": "keep", "desc": "", "bbox": [680, 355, 240, 197]}], (1024, 1024))
        self.assertEqual([self.b.sentence(b) for b in boxes], [
            "A small white sailing boat <boat>.", "Paint the door red <door>.",
            "Move the lighthouse <tower> from <ref_image_0>.", "Keep <house> unchanged."])
        rows = self.b.bfl_rows(boxes, FRAME)
        self.assertEqual(rows[0], {"id": "boat", "from": None, "src_bbox": None, "tgt_bbox": [684, 98, 830, 293], "desc": "A small white sailing boat"})
        self.assertEqual(rows[2], {"id": "tower", "from": "ref_image_0", "src_bbox": [88, 591, 539, 752], "tgt_bbox": [88, 293, 539, 454], "desc": "lighthouse"})
        self.assertEqual(rows[3]["src_bbox"], rows[3]["tgt_bbox"])

    def test_a_box_the_prompt_names_gets_no_sentence(self) -> None:
        boxes = self.b.normalize_boxes([TOWER, HOUSE], (1024, 1024))
        out = self.b.compile_prompt("Take the <tower> away, the sea shows behind it.", boxes, FRAME)
        self.assertEqual(out["sentences"], ["In <ref_image_0>, keep the keeper's house <house> unchanged.",
                                            "Keep everything else in the image exactly unchanged."])
        self.assertTrue(out["prompt"].startswith("Take the <tower> away, the sea shows behind it. In <ref_image_0>, keep"))
        both = self.b.compile_prompt("In <ref_image_0>, take <tower> away and leave <house>. Keep everything else as it is.", boxes, FRAME)
        self.assertEqual(both["sentences"], [])
        self.assertEqual(both["prompt"], "In <ref_image_0>, take <tower> away and leave <house>. Keep everything else as it is. "
                         + json.dumps(both["rows"], ensure_ascii=False))
        named_image = self.b.compile_prompt("Edit <ref_image_0> at dusk.", boxes, FRAME)
        self.assertEqual(named_image["sentences"][0], "Remove the lighthouse tower <tower> completely and fill its place with the surrounding background.")

    def test_invalid_boxes_are_refused_with_a_reason(self) -> None:
        cases = [([], "invalid_box"), ([{**TOWER, "intent": "paint"}], "invalid_box"), ([{**TOWER, "id": "1x"}], "invalid_box"),
                 ([TOWER, dict(TOWER)], "invalid_box"), ([{**TOWER, "bbox": [605, 90, 165, 999]}], "box_outside_picture"),
                 ([{**TOWER, "intent": "move"}], "invalid_box"), ([{**TOWER, "target_bbox": [0, 0, 4, 4]}], "invalid_box"),
                 ([{"id": "a", "intent": "add", "desc": "", "bbox": [0, 0, 10, 10]}], "invalid_box"),
                 ([{**TOWER, "desc": "x" * 161}], "invalid_box"), ([{**TOWER, "bbox": [1.5, 0, 10, 10]}], "invalid_box")]
        for raw, code in cases:
            with self.subTest(raw=raw), self.assertRaises(self.b.BoxError) as ctx:
                self.b.normalize_boxes(raw, (1024, 1024))
            self.assertEqual(ctx.exception.code, code)

    def test_detection_ids_number_left_to_right(self) -> None:
        self.assertEqual(self.b.detection_ids("Lighthouse", 2), ["lighthouse_1", "lighthouse_2"])
        self.assertEqual(self.b.detection_ids("3 boats", 1), ["obj_3_boats_1"])
        self.assertEqual(self.b.detection_ids("dog", 2, {"dog_1"}), ["dog_2", "dog_3"])


class BoxMaskTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.b = _box_mod()

    def test_remove_box_feathered_and_keep_box_cut_out_hard(self) -> None:
        boxes = self.b.normalize_boxes([TOWER, HOUSE], (1024, 1024))
        made = self.b.box_mask(boxes, (1024, 1024))
        mask = np.asarray(Image.open(io.BytesIO(made["png"])))
        self.assertEqual(mask.shape, (1024, 1024))
        self.assertEqual(made["feather_px"], 6.14)
        self.assertEqual(int(mask[300, 650]), 255)  # inside the tower, outside the house
        self.assertEqual(int(mask[400, 700]), 0)    # tower and house overlap: Keep wins
        self.assertTrue(0 < int(mask[300, 605]) < 255)  # the edge is soft
        self.assertEqual(int(mask[300, 575]), 0)  # nothing 5 feathers past the box
        self.assertEqual(int(mask[50, 650]), 0)

    def test_mask_plan_one_operation_move_refused(self) -> None:
        boxes = self.b.normalize_boxes([TOWER, HOUSE], (1024, 1024))
        self.assertEqual(self.b.mask_plan(boxes), {"operation": "remove", "intent": "remove", "prompt": "lighthouse tower",
                                                   "changing": ["tower"], "kept": ["house"]})
        add = self.b.normalize_boxes([{"id": "boat", "intent": "add", "desc": "a white boat", "bbox": [100, 700, 200, 150]}], (1024, 1024))
        self.assertEqual(self.b.mask_plan(add, "")["operation"], "fill")
        self.assertEqual(self.b.mask_plan(add, "two red boats")["prompt"], "two red boats")
        move = self.b.normalize_boxes([{**TOWER, "intent": "move", "target_bbox": [300, 90, 165, 462]}], (1024, 1024))
        with self.assertRaises(self.b.BoxError) as ctx:
            self.b.mask_plan(move, "", "Qwen-Image 2.1 Edit")
        self.assertEqual(ctx.exception.code, "box_move_unavailable")
        self.assertIn("Move is not available for Qwen-Image 2.1 Edit", ctx.exception.message)
        mixed = self.b.normalize_boxes([TOWER, {"id": "boat", "intent": "add", "desc": "a boat", "bbox": [100, 700, 200, 150]}], (1024, 1024))
        with self.assertRaises(self.b.BoxError) as ctx:
            self.b.mask_plan(mixed)
        self.assertEqual(ctx.exception.code, "box_mixed_intents")
        with self.assertRaises(self.b.BoxError):
            self.b.mask_plan(self.b.normalize_boxes([HOUSE], (1024, 1024)))

    def test_klein_region_grows_the_changing_boxes_only(self) -> None:
        boxes = self.b.normalize_boxes([TOWER, HOUSE], (1024, 1024))
        made = self.b.region_mask(boxes, (1024, 1024))
        mask = np.asarray(Image.open(io.BytesIO(made["png"])))
        self.assertEqual(made["grow_px"], 41)
        self.assertEqual(made["cover"], [605, 90, 920, 552])
        self.assertEqual(int(mask[300, 650]), 255)
        self.assertGreater(int(mask[300, 605 - 20]), 0)        # grown past the box
        self.assertEqual(int(mask[300, 605 - 60]), 0)          # not further
        self.assertEqual(int(mask[450, 880]), 0)               # the house beyond the tower's grow stays original


class ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.image_contract = api._image_contract_module()

    def _edit(self, **over):
        e = base.ContractTests._edit(self, operation="box", prompt="", crop_box=[431, 41, 512, 560],
                                     work_size=self.c.work_size(512, 560, 1024, 16), mask_bbox=[564, 49, 811, 593],
                                     boxes=self.c.box_module().normalize_boxes([TOWER, HOUSE], (1024, 1024)))
        e.update(over)
        return e

    def test_box_snapshot_carries_the_boxes_and_rebuilds(self) -> None:
        basis, policy = base.ContractTests._basis(self)
        snap = self.c.build_edit_snapshot(self._edit(), BOX, basis, policy, 7)
        self.assertEqual(snap["target_id"], BOX)
        self.assertEqual(snap["effective_input"]["edit"]["boxes"][0]["id"], "tower")
        self.assertTrue(snap["artist_input"]["prompt"].startswith("In <ref_image_0>, remove the lighthouse tower <tower>"))
        self.assertIn('"src_bbox": [88, 340, 912, 662]', snap["artist_input"]["prompt"])
        self.assertEqual(self.image_contract.validate_snapshot(copy.deepcopy(snap)), self.image_contract.canonical_bytes(snap))

    def test_request_identity_includes_the_boxes(self) -> None:
        basis, policy = base.ContractTests._basis(self)
        a = self.c.build_edit_snapshot(self._edit(), BOX, basis, policy, 7)
        moved = [dict(TOWER, bbox=[606, 90, 165, 462]), HOUSE]
        b = self.c.build_edit_snapshot(self._edit(boxes=self.c.box_module().normalize_boxes(moved, (1024, 1024))), BOX, basis, policy, 7)
        renamed = [dict(TOWER, desc="white tower"), HOUSE]
        c = self.c.build_edit_snapshot(self._edit(boxes=self.c.box_module().normalize_boxes(renamed, (1024, 1024))), BOX, basis, policy, 7)
        digests = {self.image_contract.sha256(self.image_contract.validate_snapshot(s)) for s in (a, b, c)}
        self.assertEqual(len(digests), 3)

    def test_tampered_box_snapshots_are_refused(self) -> None:
        basis, policy = base.ContractTests._basis(self)
        good = self._edit()
        for bad in ({**good, "boxes": [dict(TOWER, intent="smash"), HOUSE]},
                    {**good, "boxes": [dict(TOWER, desc="  lighthouse   tower ")]},          # not canonical
                    {**good, "boxes": [dict(HOUSE, bbox=[10, 900, 100, 100]), TOWER]},       # outside the crop
                    {k: v for k, v in good.items() if k != "boxes"}):
            with self.subTest(bad=str(bad.get("boxes"))[:60]), self.assertRaises(self.c.EditRequestError):
                self.c.build_edit_snapshot(bad, BOX, basis, policy, 1)
        with self.assertRaises(self.c.EditRequestError):  # a box edit only runs on the box target
            self.c.build_edit_snapshot(good, self.c.KLEIN_TARGET_ID, basis, policy, 1)
        with self.assertRaises(self.c.EditRequestError):  # and the box target only takes box edits
            self.c.build_edit_snapshot(base.ContractTests._edit(self), BOX, basis, policy, 1)
        snap = self.c.build_edit_snapshot(good, BOX, basis, policy, 1)
        snap["artist_input"]["prompt"] = snap["artist_input"]["prompt"].replace("tower", "house", 1)
        with self.assertRaises(Exception):
            self.image_contract.validate_snapshot(snap)

    def test_normalize_box_requests_per_model(self) -> None:
        native = self.c.normalize_request({"operation": "box", "boxes": [TOWER, HOUSE], "model": {"family": "flux3-klein"}})
        self.assertEqual((native["operation"], native["target_id"], native["box_mode"]), ("box", BOX, "native"))
        # wave 3: FLUX.2 Klein takes Add (as one Fill through the mask) plus Keep; Change / Remove / Move are FLUX.3 Klein's
        boat = {"id": "boat", "intent": "add", "desc": "a small white sailing boat", "bbox": [120, 700, 210, 160]}
        mask = self.c.normalize_request({"operation": "box", "boxes": [boat, HOUSE], "model": {"family": "flux2-klein"}})
        self.assertEqual((mask["operation"], mask["target_id"], mask["box_mode"], mask["prompt"]), ("fill", KLEIN2, "mask", "a small white sailing boat"))
        for intent, extra in (("remove", {}), ("change", {"desc": "Paint the door red"}), ("move", {"target_bbox": [300, 90, 165, 462]})):
            with self.subTest(intent=intent), self.assertRaises(self.c.EditRequestError) as ctx:
                self.c.normalize_request({"operation": "box", "boxes": [dict(TOWER, intent=intent, **extra)], "model": {"family": "flux2-klein"}})
            self.assertEqual(ctx.exception.code, "box_move_unavailable" if intent == "move" else "box_intent_unavailable")
        with self.assertRaises(self.c.EditRequestError):
            self.c.normalize_request({"operation": "fill", "prompt": "x", "boxes": [TOWER]})

    def test_qwen_is_not_offered_for_box_but_keeps_its_edits(self) -> None:
        caps = self.c.load_capabilities()
        by = {f["family"]: f for f in caps["families"]}
        self.assertNotIn("box", by["qwen-image-2.1"]["operations"])
        for op in ("fill", "replace", "remove", "restyle", "relight", "outpaint"):
            self.assertIn(op, by["qwen-image-2.1"]["operations"])
        boxed = sorted(f["family"] for f in caps["families"] if "box" in (f.get("operations") or {}))
        # Changed by w24-h3img + w24-krea + w24-edit2 (owner merge W-24): P-H3-Image offers Box (Add, Keep); Krea 2 Edit's Box
        # runs on Kroma and is OFFERED with the measured warning (edit2 decision 4, "offered, not hidden").
        self.assertEqual(boxed, ["flux2-klein", "flux3-klein", "krea2", "p-h3-image"])
        self.assertEqual(by["p-h3-image"]["operations"]["box"]["intents"], ["add", "keep"])
        self.assertEqual(sorted(f["family"] for f in caps["families"] if ((f.get("operations") or {}).get("box") or {}).get("available")), ["flux2-klein", "flux3-klein", "krea2", "p-h3-image"])
        krea_box = next(f for f in caps["families"] if f["family"] == "krea2" and "box" in (f.get("operations") or {}))["operations"]["box"]
        self.assertEqual((krea_box["variant"] if "variant" in krea_box else None, krea_box["target_id"]), (None, "krea2-edit-kroma-v1"))
        self.assertEqual(krea_box["warning"], "A box is edited like Fill: the grey area stays grey on flat pictures")
        self.assertEqual(by["flux2-klein"]["operations"]["box"]["intents"], ["add", "keep"])
        self.assertEqual(by["flux3-klein"]["operations"]["box"]["intents"], ["add", "change", "move", "keep", "remove"])
        with self.assertRaises(self.c.EditRequestError) as ctx:
            self.c.normalize_request({"operation": "box", "boxes": [TOWER, HOUSE], "model": {"family": "qwen-image-2.1"}})
        self.assertEqual(ctx.exception.code, "edit_not_available")


class MoveCarryTests(unittest.TestCase):
    """Wave 3: Move carries the object's own pixels; only the source box and a narrow ring take the model."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.b = _box_mod()

    def _scene(self):
        rng = np.random.default_rng(7)
        pic = np.zeros((512, 512, 3), dtype=np.uint8)
        pic[..., 0] = np.linspace(40, 200, 512)[None, :]
        pic[..., 2] = 150
        pic[100:300, 300:360] = rng.integers(0, 255, (200, 60, 3))  # the "tower": texture the model could never redraw
        return pic

    def test_object_pixels_land_on_the_removed_picture_and_only_the_ring_changes(self) -> None:
        # wave 4: the ring pass sees the Remove pass result with the object's own pixels at the target;
        # only a narrow ring around the carried object takes its output, never the source (the Remove
        # pass did that) and never outside the target box.
        pic = self._scene()
        move = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                        "target_bbox": [100, 90, 80, 220]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[100:300, 300:360] = 255
        removed = pic.copy()
        removed[90:310, 290:370] = (90, 0, 150)  # what the Remove pass left at the source
        carry = self.b.move_carry(_png_rgb(pic), move, {"tower": _png_l(obj)}, _png_rgb(removed))
        base_img = np.asarray(Image.open(io.BytesIO(carry["base_png"])).convert("RGB")).astype(int)
        mask = np.asarray(Image.open(io.BytesIO(carry["mask_png"])).convert("L"))
        self.assertEqual(carry["moves"][0]["landing"], [100, 90, 80, 220])
        self.assertEqual(carry["moves"][0]["mask_source"], "sam3")
        self.assertFalse(carry["moves"][0]["grounded"])  # the object ends 10 px above its box bottom
        ring = carry["ring_px"] + 1  # + 1: the antialiased edge rounds the mask's corners
        core = (slice(100 + ring, 300 - ring), slice(110 + ring, 170 - ring))
        self.assertEqual(int(np.abs(base_img[core] - pic[100 + ring:300 - ring, 300 + ring:360 - ring]).max()), 0)
        self.assertEqual(int(mask[core].max()), 0)  # the carried core never takes model pixels
        self.assertEqual(int(np.abs(base_img[95:305, 290:370] - removed[95:305, 290:370]).max()), 0)  # the source is the Remove result
        self.assertEqual(int(mask[90:310, 290:370].max()), 0)  # the ring pass never touches the source
        target = np.zeros((512, 512), dtype=bool)
        target[90:310, 100:180] = True
        self.assertEqual(int(mask[~target].max()), 0)
        self.assertEqual(int(np.abs(base_img[~target] - removed[~target]).max()), 0)
        self.assertGreater(int(mask[200, 110 - 1 + 2]), 0)  # the ring at the object's edge inside the target box
        self.assertEqual(int(mask[200, 140]), 0)
        self.assertEqual(int(mask[95, 105]), 0)  # inside the target box, far from the object: unchanged
        self.assertEqual([(b["id"], b["intent"]) for b in carry["model_boxes"]], [("tower_moved", "keep")])
        self.assertEqual(carry["model_boxes"][0]["bbox"], [100, 90, 80, 220])

    def test_one_instance_no_union_no_notch_closing(self) -> None:
        # the object is SAM3's instance as drawn: an occluder's notch is not carried (no closing)
        pic = self._scene()
        move = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                        "target_bbox": [100, 90, 80, 220]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[100:300, 300:360] = 255
        obj[180:240, 330:360] = 0  # a roof bites into the tower
        carry = self.b.move_carry(_png_rgb(pic), move, {"tower": _png_l(obj)})
        base_img = np.asarray(Image.open(io.BytesIO(carry["base_png"])).convert("RGB")).astype(int)
        self.assertEqual(int(np.abs(base_img[195:225, 145:165] - pic[195:225, 145:165]).max()), 0)  # the notch stays what was there
        self.assertNotIn("notch_px", carry["moves"][0])
        # pick_instance: the instance with the best IoU with the box wins; a union reaching out of the box loses
        f = Modules.load()._box_find_module
        tower = np.zeros((512, 512), dtype=np.uint8)
        tower[100:300, 300:360] = 255
        union = tower.copy()
        union[200:300, 300:500] = 255  # tower + the attached house
        speck = np.zeros((512, 512), dtype=np.uint8)
        speck[100:104, 300:304] = 255
        chosen, facts = f.pick_instance([_png_l(union), _png_l(speck), _png_l(tower)], [290, 90, 80, 220])
        self.assertTrue(np.array_equal(np.asarray(Image.open(io.BytesIO(chosen)).convert("L")), tower))
        self.assertEqual([x["index"] for x in facts], [0, 1, 2])
        self.assertGreater(facts[2]["iou"], facts[0]["iou"])
        self.assertEqual(f.pick_instance([], [0, 0, 4, 4]), (None, []))
        graph = f.build_segment_graph("x.png [temp]", [290, 90, 80, 220], "tower")
        self.assertIs(graph["4"]["inputs"]["individual_masks"], True)

    def test_remove_plan_takes_the_object_grown_inside_its_box_and_grounds_it(self) -> None:
        pic = self._scene()
        boxes = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                         "target_bbox": [100, 90, 80, 220]},
                                        {"id": "house", "intent": "keep", "desc": "house", "bbox": [370, 250, 100, 60]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[100:308, 300:360] = 255  # stands on its box bottom (309)
        plan = self.b.move_remove_plan(_png_rgb(pic), boxes, {"tower": _png_l(obj)})
        mask = np.asarray(Image.open(io.BytesIO(plan["mask_png"])).convert("L"))
        ring = plan["ring_px"]
        self.assertEqual([(b["id"], b["intent"]) for b in plan["boxes"]], [("tower", "remove"), ("house", "keep")])
        self.assertEqual(int(mask[200, 330]), 255)
        self.assertEqual(int(mask[200, 300 - ring]), 255)  # the antialiased rim goes too
        self.assertGreater(int(mask[200, 300 - 2 * ring + 1]), 0)
        outside = np.ones((512, 512), dtype=bool)
        outside[90:310, 290:370] = False
        self.assertEqual(int(mask[outside].max()), 0)  # nothing outside the source box
        self.assertTrue(plan["moves"][0]["grounded"])
        carry = self.b.move_carry(_png_rgb(pic), boxes, {"tower": _png_l(obj)})
        move = carry["moves"][0]
        self.assertTrue(move["grounded"])
        gx, gy, gw, gh = move["ground"]
        self.assertTrue(100 <= gx and gx + gw <= 180 and 90 <= gy and gy + gh <= 310, move["ground"])
        self.assertLess(gx, 110)  # reaches past the base on both sides
        # wave 6 (c): the ground is the completion job's (FLUX.2 Klein Add path), not a Change box in the ring pass
        self.assertEqual([(b["id"], b["intent"]) for b in carry["model_boxes"]], [("tower_moved", "keep"), ("house", "keep")])
        self.assertIn("stands on the ground", carry["completion"][0]["prompt"])
        self.assertEqual(gy + gh, 310)  # the ground runs on down to the target box bottom
        mask = np.asarray(Image.open(io.BytesIO(carry["completion_png"])).convert("L"))
        self.assertGreater(int(mask[gy + gh - 3, 104]), 0)  # the ground strip beside the base takes the completion job
        self.assertEqual(int(mask[200, 140]), 0)
        self.assertEqual(int(np.asarray(Image.open(io.BytesIO(carry["mask_png"])).convert("L"))[gy + gh - 3, 104]), 0)

    def test_remove_pass_is_pasted_back_without_a_seam(self) -> None:
        # Klein shifts the crop's light: a model output 13 brighter must meet the untouched picture
        # without a step at the mask's edge, and nothing outside the mask may change
        sky = np.zeros((512, 512, 3), dtype=np.uint8)
        sky[...] = np.linspace(120, 200, 512)[:, None, None]
        mask = np.zeros((512, 512), dtype=np.uint8)
        mask[100:300, 200:260] = 255
        crop = [100, 50, 300, 300]
        model = np.clip(sky[50:350, 100:400].astype(int) + 13, 0, 255).astype(np.uint8)
        out = self.b.move_blend(_png_rgb(sky), _png_l(mask), _png_rgb(model), crop)
        comp = np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(int)
        self.assertEqual(out["changed_outside_mask"], 0)
        self.assertTrue(np.array_equal(comp[mask == 0], sky[mask == 0]))
        self.assertLessEqual(int(np.abs(comp[100:300, 200:260] - sky[100:300, 200:260]).max()), 2)  # the light shift is gone
        step = np.abs(comp[150:250, 200] - comp[150:250, 199]).max()
        self.assertLessEqual(int(step), 2)

    def test_remove_pass_sees_a_smooth_fill_not_the_object(self) -> None:
        pic = self._scene()
        boxes = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                         "target_bbox": [100, 90, 80, 220]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[100:300, 300:360] = 255
        plan = self.b.move_remove_plan(_png_rgb(pic), boxes, {"tower": _png_l(obj)})
        seen = np.asarray(Image.open(io.BytesIO(self.b.move_prefill(_png_rgb(pic), plan["mask_png"]))).convert("RGB")).astype(int)
        hole = np.asarray(Image.open(io.BytesIO(plan["mask_png"])).convert("L")) > 0
        self.assertTrue(np.array_equal(seen[~hole], pic[~hole].astype(int)))
        inside = seen[110:290, 310:350]
        self.assertLess(float(inside.std(axis=(0, 1)).max()), 12.0)  # the tower's texture (std ~74) is gone
        self.assertLess(float(np.abs(inside[..., 2] - 150).max()), 4)  # the background's blue runs on
        self.assertLess(float(np.abs(np.diff(seen[200, 280:380, 0])).max()), 4)  # no step at the fill's edge

    def _occluded(self):
        # w5: the keeper's house stands in front of the tower's lower right; SAM3's tower instance has its notch
        pic = self._scene()
        pic[250:310, 330:420] = (200, 200, 60)  # the house (in front)
        boxes = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                         "target_bbox": [100, 90, 80, 220]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[100:308, 300:360] = 255
        obj[250:310, 330:420] = 0
        house = np.zeros((512, 512), dtype=np.uint8)
        house[250:310, 330:420] = 255
        return pic, boxes, obj, house

    def test_remove_keeps_an_occluder_that_reaches_into_the_ring(self) -> None:
        # owner decision w5 (d): the Remove pass never takes another SAM3 instance (the house's gable survives)
        pic, boxes, obj, house = self._occluded()
        plain = self.b.move_remove_plan(_png_rgb(pic), boxes, {"tower": _png_l(obj)})
        kept = self.b.move_remove_plan(_png_rgb(pic), boxes, {"tower": _png_l(obj)}, {"tower": _png_l(house)})
        m0 = np.asarray(Image.open(io.BytesIO(plain["mask_png"])).convert("L"))
        m1 = np.asarray(Image.open(io.BytesIO(kept["mask_png"])).convert("L"))
        self.assertGreater(int(m0[255:305, 333:368].max()), 0)  # wave 4: the object's rings ate into the house
        self.assertEqual(int(m1[255:305, 333:368].max()), 0)  # the house stays
        self.assertEqual(int(m1[200, 330]), 255)  # the tower above the house still goes
        self.assertGreater(kept["moves"][0]["protected_px"], 0)
        self.assertEqual(self.b.move_occluder_box([290, 90, 80, 220], (512, 512)), [268, 68, 124, 264])
        # SAM3 may draw the tower and the house as one instance: the house is still what is left of it
        f = Modules.load()._box_find_module
        both = np.maximum(obj, house)
        got = f.occluder_union([_png_l(both), _png_l(obj)], _png_l(obj))
        self.assertTrue(np.array_equal(np.asarray(Image.open(io.BytesIO(got)).convert("L")) > 0, (house > 0) & (obj == 0)))
        self.assertIsNone(f.occluder_union([_png_l(obj)], _png_l(obj)))
        # a neighbour drawn 3 px over the tower's outline: the sliver along the tower is not an occluder
        fringe = house.copy()
        fringe[100:250, 297:300] = 255
        fringe[100:250, 360:363] = 255
        occ = self.b.move_occluder((512, 512), obj.astype(np.float32) / 255.0, _png_l(fringe))
        self.assertFalse(occ[100:240, 290:370].any())
        self.assertTrue(occ[260:300, 365:415].all())
        # the Remove pass's guess never draws on a kept occluder (a dark gable pulled a smudge into the sky)
        dark = pic.copy()
        dark[250:310, 330:420] = 0
        seen0 = np.asarray(Image.open(io.BytesIO(self.b.move_prefill(_png_rgb(dark), kept["mask_png"]))).convert("RGB")).astype(int)
        seen1 = np.asarray(Image.open(io.BytesIO(self.b.move_prefill(_png_rgb(dark), kept["mask_png"], kept["keep_out_png"]))).convert("RGB")).astype(int)
        self.assertLess(int(seen0[245, 340, 2]), 140)  # pulled towards the black house
        self.assertGreater(int(seen1[245, 340, 2]), 146)  # the background's blue (150) runs on

    def test_the_hidden_part_is_generated_not_carried_and_recorded(self) -> None:
        # owner decision w5 (c), wave 6 (c): the notch the house covered is generated at the target, nothing carried
        # there - by the dedicated completion job (FLUX.2 Klein's Add path), not by Change boxes in the ring pass;
        # the layer records those pixels (and the ground) as generated
        pic, boxes, obj, house = self._occluded()
        removed = pic.copy()
        removed[90:250, 290:370] = (90, 0, 150)
        carry = self.b.move_carry(_png_rgb(pic), boxes, {"tower": _png_l(obj)}, _png_rgb(removed), {"tower": _png_l(house)})
        move = carry["moves"][0]
        base_img = np.asarray(Image.open(io.BytesIO(carry["base_png"])).convert("RGB")).astype(int)
        ring_mask = np.asarray(Image.open(io.BytesIO(carry["mask_png"])).convert("L"))
        mask = np.asarray(Image.open(io.BytesIO(carry["completion_png"])).convert("L"))
        gen = np.asarray(Image.open(io.BytesIO(move["generated_png"])).convert("L")) > 0
        self.assertEqual([b["id"] for b in carry["model_boxes"]], ["tower_moved"])  # no Change boxes for hidden part or ground
        self.assertEqual(len(carry["completion"]), 1)
        job = carry["completion"][0]
        self.assertEqual((job["id"], job["target_bbox"]), ("tower", [100, 90, 80, 220]))
        self.assertIn("missing part of the tower", job["prompt"])
        self.assertIn("ground", job["prompt"])
        hx, hy, hw, hh = move["hidden"]
        self.assertTrue(100 <= hx and hx + hw <= 180 and 245 <= hy and hy + hh <= 310, move["hidden"])
        self.assertTrue(hx <= 140 and hx + hw >= 170, move["hidden"])  # the tower's columns above the house (330..360 -> 140..170)
        self.assertEqual(int(mask[280, 150]), 255)  # the notch at the target takes the completion job entirely
        self.assertEqual(int(ring_mask[280, 150]), 0)  # ... and never the ring pass
        self.assertFalse(((ring_mask > 0) & (mask > 0)).any())
        self.assertTrue(gen[280, 150])
        # nothing carried into the notch from the house's place: the completion starts from the tower's own wall mirrored
        # across its edge (w6 render round 2: from the removed background FLUX.2 Klein kept sky inside the tower)
        self.assertFalse(np.array_equal(base_img[280, 150], removed[280, 150]))
        self.assertFalse((base_img[254:308, 142:168] == (200, 200, 60)).all(axis=2).any())  # never the house's yellow
        tower_cols = pic[254:300, 300:330].reshape(-1, 3).astype(int)
        seeded = base_img[260:300, 145:165].reshape(-1, 3)
        self.assertLess(abs(float(seeded.mean()) - float(tower_cols.mean())), 25)  # the tower's texture level, not the removed fill (90, 0, 150)
        self.assertTrue(np.all(gen[254:308, 142:168]))  # the whole notch (below the tower's 2 px rim) (the house's place in the tower's columns) is generated
        self.assertGreater(move["hidden_px"], 30 * 50)
        self.assertFalse(gen[200, 140])  # the carried core is never generated
        self.assertEqual(int(mask[200, 140]), 0)
        self.assertEqual(int(ring_mask[200, 140]), 0)
        # owner decision w5 (b): grounded -> ground across the whole target box (the artist's box), down to its bottom
        self.assertTrue(move["grounded"])
        self.assertEqual(move["landing"], [100, 90, 80, 220])
        gx, gy, gw, gh = move["ground"]
        self.assertEqual((gx, gx + gw, gy + gh), (100, 180, 310))
        self.assertTrue(gen[307, 105] and gen[307, 175])
        # the ring pass starts from the ground the tower stood on (its source, moved), never from the house
        self.assertLessEqual(int(np.abs(base_img[303, 120] - removed[303, 310].astype(int)).max()), 3)  # left of the house at the source: carried as the start
        self.assertFalse((base_img[300:310, 140:180] == (200, 200, 60)).all(axis=2).any())  # no house pixels travel
        outside = np.ones((512, 512), dtype=bool)
        outside[90:310, 100:180] = False
        self.assertFalse(gen[outside].any())
        self.assertEqual(int(mask[outside].max()), 0)
        self.assertEqual(int(ring_mask[outside].max()), 0)
        # every generated pixel is the completion job's (alpha >= 0.5 there)
        self.assertTrue(np.all(mask[gen] >= 128))

    def test_an_identity_move_completes_nothing_under_an_occluder_that_stays(self) -> None:
        # wave 6, owner decision b: the identity move (offset 0) is the pipeline's floor; the house that stays in
        # front of the tower is not painted over by the completion
        pic, boxes, obj, house = self._occluded()
        same = self.b.normalize_boxes([dict(boxes[0], target_bbox=list(boxes[0]["bbox"]))], (512, 512))
        carry = self.b.move_carry(_png_rgb(pic), same, {"tower": _png_l(obj)}, _png_rgb(pic), {"tower": _png_l(house)})
        self.assertEqual(carry["moves"][0]["hidden_px"], 0)
        if carry["completion_png"] is not None:
            mask = np.asarray(Image.open(io.BytesIO(carry["completion_png"])).convert("L"))
            self.assertEqual(int(mask[255:300, 335:360].max()), 0)  # the house in the tower's columns stays

    def test_wave6_hidden_part_follows_the_objects_outline_not_the_occluders(self) -> None:
        # w6 render round 1 (headland): the w5 rectangle cut by the house made the completion draw the house's stepped
        # outline; the hidden part is now the tower's own right edge carried down behind the house
        pic, boxes, obj, house = self._occluded()
        house2 = np.zeros((512, 512), dtype=np.uint8)
        house2[230:310, 345:420] = 255  # a roof step: higher right of x 345
        house2[260:310, 330:345] = 255
        obj2 = np.zeros((512, 512), dtype=np.uint8)
        obj2[100:308, 300:360] = 255
        obj2[house2 > 0] = 0
        occ = self.b.move_occluder((512, 512), obj2.astype(np.float32) / 255.0, _png_l(house2))
        hidden = self.b.move_hidden(obj2.astype(np.float32) / 255.0, occ, [290, 90, 80, 220], 3)
        self.assertTrue(hidden[240:300, 348:360].all())  # behind the higher step, out to the tower's edge (x 359; the 2 px rim is the carried edge)
        self.assertTrue(hidden[270:300, 333:345].all())  # behind the lower step
        self.assertFalse(hidden[:, 361:].any())  # never past the tower's own right edge (the house runs on to 420)
        self.assertFalse(hidden[:, :300].any())

    def test_wave6_the_remove_pass_takes_the_tip_above_the_instance(self) -> None:
        # the lighthouse: SAM3's instance starts at y 113, the rod tip (y 91-99) stayed as a speck in every w4/w5 render
        pic = self._scene()
        boxes = self.b.normalize_boxes([{"id": "tower", "intent": "move", "desc": "tower", "bbox": [290, 90, 80, 220],
                                         "target_bbox": [100, 90, 80, 220]}], (512, 512))
        obj = np.zeros((512, 512), dtype=np.uint8)
        obj[110:300, 300:360] = 255
        obj[110:116, 300:325] = 0  # a narrow top (the cap)
        plan = self.b.move_remove_plan(_png_rgb(pic), boxes, {"tower": _png_l(obj)})
        mask = np.asarray(Image.open(io.BytesIO(plan["mask_png"])).convert("L"))
        self.assertGreater(int(mask[95, 340]), 0)  # above the instance, in its top columns
        self.assertEqual(int(mask[95, 300 - 3 * plan["ring_px"]]), 0)  # not across the whole box
        self.assertEqual(int(mask[85, 340]), 0)  # never above the artist's box

    def test_wave6_unghost_takes_a_smooth_dark_smear_out_of_a_plain_sky(self) -> None:
        sky = np.zeros((256, 256, 3), dtype=np.float32)
        sky[...] = np.linspace(170, 190, 256)[:, None, None]
        sky[..., 2] += 30
        rng = np.random.default_rng(3)
        hole = np.zeros((256, 256), dtype=np.uint8)
        hole[40:200, 100:150] = 255
        smear = sky.copy()
        yy, xx = np.mgrid[0:256, 0:256]
        smear -= (18.0 * np.exp(-(((xx - 125) / 14.0) ** 2) - (((yy - 120) / 50.0) ** 2)))[..., None]  # a dark tower-shaped ghost
        smear += rng.normal(0, 1.0, smear.shape)  # the model's grain stays
        smear = np.clip(smear, 0, 255).astype(np.uint8).astype(float)
        out = self.b.move_unghost(_png_rgb(np.clip(sky, 0, 255).astype(np.uint8)), _png_l(hole), _png_rgb(smear.astype(np.uint8)))
        fixed = np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(float)
        self.assertGreater(float(np.abs(smear[100:140, 115:135] - sky[100:140, 115:135]).mean()), 12)
        self.assertLess(float(np.abs(fixed[100:140, 115:135] - sky[100:140, 115:135]).mean()), 3)
        self.assertTrue(np.array_equal(fixed[hole == 0], smear[hole == 0]))  # outside: untouched
        self.assertGreater(out["unghost_px"], 0)

    def test_scaled_target_keeps_aspect_and_the_box_carries_without_a_mask(self) -> None:
        self.assertEqual(self.b.move_fit([0, 0, 80, 200], [10, 10, 40, 40]), [22, 10, 16, 40])
        pic = self._scene()
        move = self.b.normalize_boxes([{"id": "t", "intent": "move", "desc": "tower", "bbox": [300, 100, 60, 200],
                                        "target_bbox": [50, 50, 30, 100]}], (512, 512))
        carry = self.b.move_carry(_png_rgb(pic), move, {"t": None})
        self.assertEqual((carry["moves"][0]["mask_source"], carry["moves"][0]["scale"]), ("box", 0.5))


class AdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.image_contract = api._image_contract_module()
        cls.k, _cls = api._edit_family_adapter(BOX)
        cls.q = api._edit_adapter_import()

    def test_pinned_nkd_graph(self) -> None:
        root = repository_root() / "workflows" / BOX
        graph_bytes = (root / "workflow-api.json").read_bytes()
        manifest_bytes = (root / "manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(graph_bytes).hexdigest(), self.k.GRAPH_SHA256)
        self.assertEqual(hashlib.sha256(manifest_bytes).hexdigest(), self.k.CAPABILITY_SHA256)
        self.assertNotIn(b"\r\n", graph_bytes + manifest_bytes)
        graph = json.loads(graph_bytes)
        self.assertEqual(graph["20"]["class_type"], "NKDKleinPresampling")
        self.assertEqual((graph["20"]["inputs"]["model_family"], graph["20"]["inputs"]["boxes_json"], graph["20"]["inputs"]["resize"]), ("Klein 3", "", False))
        self.assertEqual(graph["21"]["class_type"], "NKDKleinPostsampling")
        self.assertEqual(graph["7"]["inputs"]["steps"], 16)
        self.assertNotIn("upsampler", graph["20"]["inputs"])
        self.assertTrue(all(n["class_type"] not in ("SaveImage",) for n in graph.values()))
        # the existing graphs are untouched
        self.assertEqual(hashlib.sha256((repository_root() / "workflows" / "flux3-klein-sd-edit-v1" / "workflow-api.json").read_bytes()).hexdigest(),
                         self.c.EDIT_TARGETS[self.c.KLEIN_TARGET_ID]["api_graph_sha256"])

    def test_compile_changes_only_the_three_declared_pointers_and_sends_the_final_prompt(self) -> None:
        adapter = self.k.Flux3KleinBoxEditAdapter(None)
        _m, source = adapter.load_assets()
        e = ContractTests._edit(self)
        basis, policy = base.ContractTests._basis(self)
        snap = self.c.build_edit_snapshot(e, BOX, basis, policy, 4321)
        compiled = adapter.compile_graph(snap)
        diffs = [f"/{n}/inputs/{k}" for n in source for k in source[n]["inputs"] if source[n]["inputs"][k] != compiled[n]["inputs"][k]]
        self.assertEqual(sorted(diffs), sorted(["/11/inputs/image", "/20/inputs/positive", "/7/inputs/seed"]))
        self.assertEqual(compiled["20"]["inputs"]["positive"], snap["artist_input"]["prompt"])
        with self.assertRaises(self.q.QwenEditAdapterError):
            adapter.compile_graph(self.c.build_edit_snapshot(base.ContractTests._edit(self), self.c.KLEIN_TARGET_ID, basis, policy, 1))

    def test_tampered_asset_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / BOX
            root.mkdir()
            src = repository_root() / "workflows" / BOX
            (root / "manifest.json").write_bytes((src / "manifest.json").read_bytes())
            (root / "workflow-api.json").write_bytes((src / "workflow-api.json").read_bytes().replace(b'"Klein 3"', b'"Klein 2"'))
            with self.assertRaises(self.q.QwenEditAdapterError):
                self.k.Flux3KleinBoxEditAdapter(None, asset_root=tmp).load_assets()


class Klein2OriginalCropTests(unittest.TestCase):
    """FLUX.2 Klein Fill/Remove: the original crop, located by words (the grey area came back unchanged)."""

    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def test_klein2_fill_and_remove_are_not_greyed_others_are(self) -> None:
        for op in ("fill", "remove"):
            self.assertFalse(self.c.neutral_for({"operation": op, "target_id": KLEIN2}))
            self.assertEqual(self.c.neutral_for({"operation": op, "target_id": self.c.QWEN_TARGET_ID}), op)
            self.assertEqual(self.c.neutral_for({"operation": op, "target_id": self.c.KLEIN_TARGET_ID}), op)
        self.assertEqual(self.c.neutral_for({"operation": "outpaint", "target_id": KLEIN2}), "outpaint")
        src = _picture(1024, 1024)
        mask = base._disc_mask(1024, 1024, 500, 500, 80)
        target = self.c.EDIT_TARGETS[KLEIN2]
        facts = self.s.prepare(_png_rgb(src), _png_l(mask), contract=self.c, factor=1.2, target=target,
                               neutral=self.c.neutral_for({"operation": "remove", "target_id": KLEIN2}))
        crop = np.asarray(Image.open(io.BytesIO(facts["crop_png"])).convert("RGB")).astype(int)
        self.assertFalse(facts["neutral"])
        self.assertLess(int((crop == 128).all(axis=2).sum()), 50)  # no grey hole

    def test_klein2_instructions_locate_by_words(self) -> None:
        intent = {"prompt": "the lighthouse", "instruction_mode": "template", "target": ""}
        self.assertEqual(self.c.instruction({**intent, "operation": "remove"}, "in the center of the picture", KLEIN2),
                         "Remove the lighthouse in the center of the picture and fill that area with the surrounding background, "
                         "matching its texture, colour and lighting. Keep everything else in the picture exactly the same.")
        self.assertEqual(self.c.instruction({**intent, "operation": "fill", "prompt": "a white boat"}, "at the left of the picture", KLEIN2),
                         "Add a white boat at the left of the picture. Keep everything else in the picture exactly the same.")
        self.assertTrue(self.c.instruction({**intent, "operation": "remove"}, "", self.c.QWEN_TARGET_ID).startswith("Fill the grey area"))

    def test_klein2_jobs_recorded_with_the_grey_text_still_open(self) -> None:
        basis, policy = base.ContractTests._basis(self)
        e = base.ContractTests._edit(self, operation="remove", prompt="")
        snap = self.c.build_edit_snapshot(e, KLEIN2, basis, policy, 3)
        snap["artist_input"]["prompt"] = self.c.instruction(e, self.c.where_phrase(e["mask_bbox"], e["crop_box"]))  # the grey-area text
        self.assertTrue(snap["artist_input"]["prompt"].startswith("Fill the grey area"))
        self.assertEqual(self.c.rebuild_edit_snapshot(snap), snap)


class FindTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = Modules.load()
        cls.f = cls.api._box_find_module

    def test_graph_and_parse(self) -> None:
        spec = self.f.normalize({"query": "  lighthouse ", "threshold": 0.4})
        self.assertEqual(spec, {"query": "lighthouse", "threshold": 0.4, "max_boxes": 8})
        graph = self.f.build_graph(spec, "x.png [temp]")
        self.assertEqual(graph["4"]["class_type"], "SAM3_Detect")
        self.assertIs(graph["4"]["inputs"]["individual_masks"], True)
        self.assertEqual(graph["5"]["inputs"]["source"], ["4", 1])
        text = json.dumps([[{"x": 609.5, "y": 114.75, "width": 155.0, "height": 432.25, "score": 0.93},
                            {"x": 10.2, "y": 900.0, "width": 50.0, "height": 400.0, "score": 0.5}, {"x": 1, "y": 1, "width": 0.5, "height": 9}]])
        ids = lambda label, n: self.api._edit_contract_module().box_module().detection_ids(label, n)
        boxes = self.f.parse_boxes(text, 1024, 1024, spec, ids)
        self.assertEqual(boxes, [{"id": "lighthouse_2", "label": "lighthouse", "score": 0.93, "bbox": [609, 114, 155, 433]},
                                 {"id": "lighthouse_1", "label": "lighthouse", "score": 0.5, "bbox": [10, 900, 50, 124]}])
        for bad in ({"query": ""}, {"query": "x", "threshold": 2}, {"query": "x", "max_boxes": 0}):
            with self.assertRaises(self.f.FindError):
                self.f.normalize(bad)


class FindEngine(FakeEngine):
    """FakeEngine answering a SAM3 find on node 5 and listing the NKD + SAM3 classes."""

    async def object_info(self, name):
        info = await super().object_info(name)
        if name == "CheckpointLoaderSimple":
            info = {name: {"input": {"required": {"ckpt_name": [["sam3.1_multiplex_fp16.safetensors"], {}]}}}}
        extra = {"UNETLoader": ["flux3_image_klein_sd_int8_convrot.safetensors", "flux-2-klein-9b-kv-fp8.safetensors"],
                 "CLIPLoader": ["qwen3vl_4b_int8_convrot.safetensors", "qwen_3_8b_fp8mixed.safetensors"], "VAELoader": ["flux2-vae.safetensors"]}
        if name in extra:
            field = next(iter(info[name]["input"]["required"]))
            info[name]["input"]["required"][field][0] = info[name]["input"]["required"][field][0] + extra[name]
        return info

    async def history(self, pid):
        out = await super().history(pid)
        entry = out.get(pid)
        if entry and (entry["prompt"][3] or {}).get("studio", {}).get("kind") == "box_move_mask":  # SAM3 instances inside the box
            mask = np.zeros((1024, 1024), dtype=np.uint8)
            mask[114:547, 609:765] = 255
            union = mask.copy()
            mask[355:547, 700:765] = 0  # wave 6: SAM3 draws the visible tower - the house in front cuts its lower right
            union[355:547, 609:920] = 255  # the tower with the keeper's house: the instance a union would carry
            self.outputs["sam-union.png"], self.outputs["sam-mask.png"] = _png_l(union), _png_l(mask)
            entry["outputs"] = {"8": {"images": [{"filename": n, "subfolder": "", "type": "temp"} for n in ("sam-union.png", "sam-mask.png")]}}
        elif entry and (entry["prompt"][3] or {}).get("studio", {}).get("kind") == "box_move_occluders":  # w5: the house next to the tower
            house = np.zeros((1024, 1024), dtype=np.uint8)
            house[355:547, 700:920] = 255
            self.outputs["sam-house.png"] = _png_l(house)
            entry["outputs"] = {"8": {"images": [{"filename": "sam-house.png", "subfolder": "", "type": "temp"}]}}
        elif entry and (entry["prompt"][3] or {}).get("studio", {}).get("kind") == "box_find":
            entry["outputs"] = {"5": {"text": [json.dumps([[{"x": 609.5, "y": 114.75, "width": 155.0, "height": 432.25, "score": 0.93}]])]}}
        elif entry and KLEIN2 in json.dumps(entry["prompt"][3] or {}):
            entry["outputs"] = {"94": entry["outputs"]["477"]}
        elif entry and BOX in json.dumps(entry["prompt"][3] or {}):
            crop = Image.open(io.BytesIO(self.uploads[-1].split(b"\r\n\r\n", 3)[-1].rsplit(b"\r\n--", 1)[0]))
            name = entry["outputs"]["477"]["images"][0]["filename"]
            self.outputs[name] = _png_rgb(np.full((crop.height, crop.width, 3), (20, 60, 220), dtype=np.uint8))  # the crop's size
            entry["outputs"] = {"9": entry["outputs"]["477"], "52": {"text": [entry["prompt"][2]["20"]["inputs"]["positive"]]}}
        return out


class BoxRouteTests(base.RouteTests):
    """/image/edit with operation box, /image/box/find and /image/box/prompt on a real composition root."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.engine.__class__ = FindEngine
        self.api._EDIT_ENGINE_PROBE.update(until=0.0, error=None)

    def box_body(self, boxes, **over):
        b = self.body(operation="box", prompt="", variants=1, model={"family": "flux3-klein"}, boxes=boxes)
        b.pop("mask")
        b.update(over)
        return b

    async def test_klein_box_edit_runs_the_nkd_graph_with_the_final_prompt(self) -> None:
        r = await self.http.post("/image/edit", json=self.box_body([TOWER, HOUSE]))
        self.assertEqual(r.status_code, 200, r.text)
        graph = self.engine.submits[-1]["graph"]
        self.assertEqual(graph["20"]["class_type"], "NKDKleinPresampling")
        positive = graph["20"]["inputs"]["positive"]
        self.assertTrue(positive.startswith("In <ref_image_0>, remove the lighthouse tower <tower> completely"), positive)
        self.assertIn('"id": "house", "from": "ref_image_0"', positive)
        ans = r.json()
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        res = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE})).json()
        self.assertTrue(res["proof"]["unmasked_identical"])
        self.assertEqual(res["effective_prompt"]["sent_prompt"], positive)
        x, y, w, h = ans["crop"]["x"], ans["crop"]["y"], ans["crop"]["w"], ans["crop"]["h"]
        self.assertTrue(x <= 605 and y <= 90 and x + w >= 920 and y + h >= 552, ans["crop"])  # the Keep box is in the crop
        # same operation id, other boxes: a different request
        again = self.box_body([dict(TOWER, bbox=[600, 90, 170, 462]), HOUSE], operation_id=self.engine.submits and r.json()["operation_id"])
        self.assertEqual((await self.http.post("/image/edit", json=again)).status_code, 409)

    async def test_the_edit_result_tool_says_and_answers_where_the_composed_picture_and_its_proof_are(self) -> None:
        # w45-s13 item 2 (probe 2): an agent judged a clean box edit failed from the published work crop. The tool text
        # names what the result holds; the answer through the agent's own handler carries the composite and the proof.
        from tests.backend.test_agent_route_tools import load_tools
        tools = load_tools()
        text = {row[0]: row[3] for row in tools.ROUTE_TOOLS}["continuo_image_edit_result"]
        for word in ("composite", "proof", "unmasked_identical", "changed_outside_mask", "crop"):
            self.assertIn(word, text)
        self.assertIn("composite", tools.schemas_for(self.api)["continuo_image_edit_result"]["parameters"]["properties"])
        r = await self.http.post("/image/edit", json=self.box_body([TOWER, HOUSE]))
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        got = json.loads(await tools.handlers_for(self.api)["continuo_image_edit_result"](
            {"edit": ans["edit_id"], "scope": SCOPE, "variant": "0", "composite": "1"}))
        self.assertTrue(got["ok"], got)
        data = got["data"]
        self.assertTrue(data["proof"]["unmasked_identical"])
        self.assertEqual(data["proof"]["changed_outside_mask"], 0)
        composed = Image.open(io.BytesIO(base64.b64decode(data["composite"]["png_b64"])))
        self.assertEqual(composed.size, (1024, 1024))  # the whole picture the artist sees, not the work crop
        self.assertLess((data["crop"]["w"], data["crop"]["h"]), (1024, 1024))

    async def test_qwen_box_is_refused_and_klein2_add_is_a_mask_edit(self) -> None:
        r = await self.http.post("/image/edit", json=self.box_body([TOWER, HOUSE], model={"family": "qwen-image-2.1"}))
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "edit_not_available"))
        boat = {"id": "boat", "intent": "add", "desc": "a small white sailing boat", "bbox": [120, 700, 210, 160]}
        r = await self.http.post("/image/edit", json=self.box_body([boat], model={"family": "flux2-klein"}))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["operation"], "fill")
        move = self.box_body([dict(TOWER, intent="move", target_bbox=[300, 90, 165, 462])], model={"family": "flux2-klein"})
        r = await self.http.post("/image/edit", json=move)
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "box_move_unavailable"))
        # w4-image: a box edit now takes an optional mask as its Limit (see LimitTests); a limit that is not the
        # picture's size or covers nothing is still refused with a reason.
        bad = self.box_body([TOWER])
        bad["mask"] = {"png_b64": base64.b64encode(_png_l(np.full((512, 512), 255, dtype=np.uint8))).decode()}
        r = await self.http.post("/image/edit", json=bad)
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "mask_size_mismatch"))
        bad["mask"] = {"png_b64": base64.b64encode(_png_l(np.zeros((1024, 1024), dtype=np.uint8))).decode()}
        r = await self.http.post("/image/edit", json=bad)
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "empty_mask"))

    async def test_klein_move_carries_the_object_and_keeps_everything_else(self) -> None:
        c = self.api._edit_contract_module()
        # Changed by w39-p2-open (was: refused box_move_unavailable "until the carry is proven"): FLUX.3 Klein's
        # Move is wired, so it is offered from the shipped capabilities, no test override.
        self.assertTrue(c.operation_capability("flux3-klein", None, "box").get("move"))
        self.addCleanup(c._capabilities_cache.clear)
        self.api._box_find_module._SEGMENT_CACHE.clear()
        self.api._box_find_module._REMOVE_CACHE.clear()
        r = await self.http.post("/image/edit", json=self.box_body([dict(TOWER, intent="move", target_bbox=[300, 90, 165, 462]), HOUSE]))
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        kinds = [((s["extra_data"] or {}).get("studio") or {}).get("kind") for s in self.engine.submits]
        self.assertEqual(kinds[-5:-1], ["box_move_mask", "box_move_occluders", "box_move_remove", "box_move_complete"])  # SAM3, its neighbours, the Remove pass, the completion job, the ring pass
        self.assertEqual(self.engine.submits[-4]["graph"]["3"]["inputs"]["text"], "building")
        remove = self.engine.submits[-3]["graph"]["20"]["inputs"]["positive"]
        # wave 6 (c): the completion job is the local FLUX.2 Klein workflow (the Add path), its instruction from the object's name
        complete = self.engine.submits[-2]
        self.assertIn(KLEIN2, json.dumps(complete["extra_data"]))
        complete_text = complete["graph"]["135"]["inputs"]["text"]
        self.assertTrue(complete_text.startswith("Add the missing part of the lighthouse tower"), complete_text)
        self.assertIn("ground under the lighthouse tower's base", complete_text)
        self.assertIn("remove the lighthouse tower <tower> completely", remove)  # (b) its own Remove job on the original
        self.assertIn("Keep the keeper's house <house> unchanged.", remove)
        self.assertNotIn("tower_moved", remove)
        ring_pass = self.engine.submits[-1]["graph"]["20"]["inputs"]["positive"]
        self.assertIn("keep the lighthouse tower <tower_moved> unchanged.", ring_pass.lower())
        self.assertNotIn("<tower> completely", ring_pass)  # the ring pass removes nothing
        self.assertNotIn("<tower_moved_ground>", ring_pass)  # wave 6 (c): ground and hidden part are the completion job's
        self.assertNotIn("<tower_moved_hidden>", ring_pass)
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        res = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        out = np.asarray(Image.open(io.BytesIO(base64.b64decode(res["composite"]["png_b64"]))).convert("RGB")).astype(int)
        src = self.apple.astype(int)
        ring = c.box_module().move_ring_px((1024, 1024))
        core_t = out[114 + ring:355 - ring, 304 + ring:460 - ring]  # SAM3's tower instance (609..765 x 114..547 less the house's notch) moved by -305
        core_s = src[114 + ring:355 - ring, 609 + ring:765 - ring]
        self.assertLessEqual(float(np.abs(core_t - core_s).mean()), 3.0)  # (c) the object's own pixels (the fake engine paints blue)
        foot_t = out[355:547 - ring, 304 + ring:395 - ring]  # the visible foot left of the house
        foot_s = src[355:547 - ring, 609 + ring:700 - ring]
        self.assertLessEqual(float(np.abs(foot_t - foot_s).mean()), 3.0)
        outside = np.ones((1024, 1024), dtype=bool)
        outside[90:552, 605:770] = False
        outside[90:552, 300:465] = False
        self.assertEqual(int(np.abs(out[outside] - src[outside]).max()), 0)
        self.assertGreater(float(np.abs(out[120:540, 620:755] - src[120:540, 620:755]).mean()), 20)  # the source was removed
        # w5 (d): the house (another SAM3 instance) reaching into the tower's rings survives the Remove pass
        self.assertEqual(int(np.abs(out[360:540, 772:900] - src[360:540, 772:900]).max()), 0)
        rec = self.api._edit_store().get(ans["edit_id"])
        facts = rec["intent"]["move"][0]
        self.assertGreater(facts["hidden_px"], 150 * 50)  # wave 6: the notch behind the house (395..460 x 355..547 at the target), along the tower's own outline
        self.assertGreater(facts["remove"]["protected_px"], 0)
        self.assertEqual(facts["complete"]["target_id"], KLEIN2)  # recorded with the layer: which job made the generated pixels
        cx, cy, cw, ch = facts["complete"]["crop"]
        self.assertTrue(cx <= 300 and cy <= 90 and cx + cw >= 465 and cy + ch >= 552, facts["complete"]["crop"])  # the target box in the crop
        self.assertGreaterEqual(cw * ch, 1.5 * 1.5 * 165 * 462 * 0.5)  # with context (1.6x per side, clipped at the picture)
        self.assertEqual(facts["complete"]["changed_outside_mask"], 0)
        gen = np.asarray(Image.open(io.BytesIO(base64.b64decode(facts["generated_mask_png_b64"]))).convert("L")) > 0
        self.assertEqual(int(gen.sum()), facts["generated_px"])
        self.assertFalse(gen[:, :300].any() or gen[:, 465:].any())  # only inside the target box
        # (a) one instance, no union: the tower instance (best IoU with the box) is the object, not tower + house
        picked = [np.asarray(Image.open(io.BytesIO(v)).convert("L")) > 0 for v in self.api._box_find_module._SEGMENT_CACHE.values() if v]
        self.assertEqual([int(m.sum()) for m in picked], [433 * 156 - 192 * 65])
        # above the landed tower, inside the target box and farther than a ring from it, the picture stays
        self.assertEqual(int(np.abs(out[92:114 - ring - 1, 310:450] - src[92:114 - ring - 1, 310:450]).max()), 0)

    async def test_find_answers_boxes_and_the_prompt_route_compiles(self) -> None:
        body = {"schema": "studio.image-box-find/1", "owner_scope": SCOPE, "source": {"image_producer_job_id": self.source_job},
                "query": "lighthouse", "wait_ms": 5000}
        r = await self.http.post("/image/box/find", json=body)
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        self.assertEqual(ans["state"], "done", ans)
        self.assertEqual(ans["boxes"], [{"id": "lighthouse_1", "label": "lighthouse", "score": 0.93, "bbox": [609, 114, 155, 433]}])
        self.assertEqual(self.engine.submits[-1]["graph"]["3"]["inputs"]["text"], "lighthouse")
        foreign = dict(body, source={"image_producer_job_id": "imgjob_" + "0" * 32})
        self.assertEqual((await self.http.post("/image/box/find", json=foreign)).status_code, 404)
        p = (await self.http.post("/image/box/prompt", json={"schema": "studio.image-box-prompt/1", "width": 1024, "height": 1024,
                                                             "boxes": [TOWER, HOUSE]})).json()
        self.assertEqual((p["box_mode"], p["model"]["target_id"]), ("native", BOX))
        self.assertTrue(p["final_prompt"].startswith("In <ref_image_0>, remove the lighthouse tower <tower>"))


for _name in [n for n in vars(base.RouteTests) if n.startswith("test_")]:
    setattr(BoxRouteTests, _name, None)


class LimitTests(BoxRouteTests):
    """Box Limit as a hard mask (board E19 "Limit = optional mask as a hard limit", lane w4-image): /image/edit with
    operation box takes an optional mask; every pixel outside it is the input's, byte for byte (real PNG round trip)."""

    async def _composite(self, body):
        r = await self.http.post("/image/edit", json=body)
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        res = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        return ans, res, np.asarray(Image.open(io.BytesIO(base64.b64decode(res["composite"]["png_b64"]))).convert("RGB"))

    def _limit(self, x0, y0, x1, y1):
        m = np.zeros((1024, 1024), dtype=np.uint8)
        m[y0:y1, x0:x1] = 255
        png = _png_l(m)
        return m, {"png_b64": base64.b64encode(png).decode(), "sha256": hashlib.sha256(png).hexdigest()}

    async def test_klein_box_edit_never_changes_a_pixel_outside_the_limit(self) -> None:
        _, free, out0 = await self._composite(self.box_body([TOWER, HOUSE]))
        free_changed = np.any(out0 != self.apple, axis=2)
        limit, wire = self._limit(560, 300, 690, 600)  # the lower left part of the tower box only
        self.assertGreater(int((free_changed & (limit == 0)).sum()), 1000)  # without a limit the edit reaches past it
        ans, res, out = await self._composite(self.box_body([TOWER, HOUSE], mask=wire))
        changed = np.any(out != self.apple, axis=2)
        self.assertEqual(int((changed & (limit == 0)).sum()), 0)  # hard limit: outside it the input, byte for byte
        self.assertTrue(np.array_equal(out[limit == 0], self.apple[limit == 0]))
        self.assertGreater(int((changed & (limit > 0)).sum()), 1000)  # inside it the edit happened
        self.assertTrue(res["proof"]["unmasked_identical"])
        self.assertEqual(ans["operation"], "box")
        # The limit is part of the request's identity: same operation id with another limit is a conflict.
        _, wire2 = self._limit(560, 300, 700, 600)
        again = self.box_body([TOWER, HOUSE], mask=wire2, operation_id=ans["operation_id"])
        self.assertEqual((await self.http.post("/image/edit", json=again)).status_code, 409)

    async def test_mask_model_box_edit_is_cut_to_the_limit_and_a_bad_fingerprint_is_refused(self) -> None:
        boat = {"id": "boat", "intent": "add", "desc": "a small white sailing boat", "bbox": [120, 700, 210, 160]}
        limit, wire = self._limit(100, 690, 220, 900)  # the left half of the boat box
        ans, res, out = await self._composite(self.box_body([boat], model={"family": "flux2-klein"}, mask=wire))
        self.assertEqual(ans["operation"], "fill")
        changed = np.any(out != self.apple, axis=2)
        self.assertEqual(int((changed & (limit == 0)).sum()), 0)
        self.assertGreater(int((changed & (limit > 0)).sum()), 500)
        bad = dict(wire, sha256="0" * 64)
        r = await self.http.post("/image/edit", json=self.box_body([boat], model={"family": "flux2-klein"}, mask=bad))
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "mask_hash_mismatch"))
        _, away = self._limit(0, 0, 50, 50)  # a limit that does not touch the box leaves nothing to change
        r = await self.http.post("/image/edit", json=self.box_body([boat], model={"family": "flux2-klein"}, mask=away))
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (422, "empty_mask"))


for _name in [n for n in vars(BoxRouteTests) if n.startswith("test_")]:
    setattr(LimitTests, _name, None)


if __name__ == "__main__":
    unittest.main()
