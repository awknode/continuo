"""H3 take sidecars (lane fs-obvb item 1): the open mctx_v1 header read by the Suite itself.

Fixtures are the headers (no tensor bytes) of real OBVPM takes from the fs-obvpm
A/B on this machine: a 141-frame root, its extend (192 raw), its prepend and a
bridge across a 243-frame take.  The seam numbers are the ones RESULT §3 states.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend" / "film-suite" / "dashboard" / "generation"
FIX = ROOT / "tests" / "backend" / "fixtures" / "h3_mctx"
ROOT_ID = "0b4efb013ba301f70489803f7ea392fcf217a53fe63f737237a10c7e6535feee"
BRIDGE_SOURCE = "ada141bcaf0ce63ecaa68a02bb21b89e715446cab4b2ff09d5e96db7ed1ed77e"


def _load():
    spec = importlib.util.spec_from_file_location("fs_h3_mctx_test", GEN / "h3_mctx.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _sidecar_bytes(meta: dict) -> bytes:
    raw = json.dumps({"__metadata__": meta}).encode()
    return struct.pack("<Q", len(raw)) + raw


class HeaderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.m = _load()

    def facts(self, name: str) -> dict:
        return self.m.take_facts(self.m.read_header(FIX / f"{name}.header.safetensors"))

    def test_root_take_has_no_parent(self) -> None:
        facts = self.facts("root")
        self.assertEqual((facts["self_id"], facts["relation"], facts["parent_id"]), (ROOT_ID, "root", ""))
        self.assertEqual((facts["delivered_frames"], facts["raw_frames"], facts["width"], facts["height"]), (141, 141, 960, 544))
        self.assertEqual((facts["pins"], facts["seams"]), ([], {}))

    def test_extend_hands_over_four_frames_before_the_parent_ends(self) -> None:
        facts = self.facts("extend")
        self.assertEqual((facts["relation"], facts["parent_id"]), ("extends", ROOT_ID))
        self.assertEqual(facts["pins"][0]["mode"], "masked")
        self.assertEqual(facts["parent_join_frame"], 137)
        self.assertEqual(facts["seams"], {"exit": {"source_id": ROOT_ID, "frame": 137}})
        self.assertEqual(141 - facts["seams"]["exit"]["frame"], 4)  # handover_edge
        self.assertEqual(facts["delivered_frames"], 157)

    def test_prepend_target_enters_at_frame_five(self) -> None:
        facts = self.facts("prepend")
        self.assertEqual((facts["relation"], facts["parent_id"]), ("prepends", ROOT_ID))
        self.assertEqual(facts["seams"], {"entry": {"source_id": ROOT_ID, "frame": 5}})
        self.assertEqual(facts["parent_join_frame"], 5)

    def test_bridge_sits_between_exit_and_entry(self) -> None:
        facts = self.facts("bridge")
        self.assertEqual(facts["relation"], "bridges")
        self.assertEqual(facts["parents"], [BRIDGE_SOURCE])
        self.assertEqual([p["mode"] for p in facts["pins"]], ["masked", "both"])
        exit_, entry = facts["seams"]["exit"]["frame"], facts["seams"]["entry"]["frame"]
        self.assertEqual((exit_, entry), (34 + 39 - 4, 141))
        self.assertEqual(entry - exit_, facts["delivered_frames"])  # the gap is exactly the delivered frames

    def test_public_projection_names_the_lineage(self) -> None:
        public = self.m.public_mctx(self.facts("extend"))
        self.assertEqual({k: public[k] for k in ("self_id", "parent_id", "relation")},
                         {"self_id": "17f0e4a958eda043b5b71fc3fea107fdae2a225c92de98d0615a08319d5b855c",
                          "parent_id": ROOT_ID, "relation": "extends"})
        self.assertIn("pins", public)
        self.assertNotIn("source_path", json.dumps(public))

    def test_not_a_sidecar_is_refused(self) -> None:
        for raw in (b"", b"\x05\x00\x00\x00\x00\x00\x00\x00{}", _sidecar_bytes({"format": "other"}),
                    struct.pack("<Q", 1 << 40) + b"{}"):
            with self.subTest(raw=raw[:12]):
                with self.assertRaises(self.m.MctxError):
                    self.m.parse_header(raw)

    def test_sidecar_path_sits_beside_the_take(self) -> None:
        self.assertEqual(self.m.sidecar_path(Path("a/Take 12.mp4")), Path("a/Take 12.mctx.safetensors"))


class PairTests(unittest.TestCase):
    def setUp(self) -> None:
        self.m = _load()
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.mp4 = Path(self.dir.name) / "take.mp4"
        self.mp4.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"x" * 4096)

    def write_sidecar(self, self_id: str) -> None:
        meta = {"format": "mctx_v1", "self_id": self_id, "parent_id": "", "relation": "", "pins": "[]",
                "delivered_frames": "124", "raw_frames": "124", "pinned_head_frames": "0", "pinned_tail_frames": "0",
                "parent_join_frame": "0", "width": "960", "height": "544", "fps": "24"}
        self.m.sidecar_path(self.mp4).write_bytes(_sidecar_bytes(meta))

    def test_pair_verifies_against_the_mp4_hash(self) -> None:
        self.write_sidecar(hashlib.sha256(self.mp4.read_bytes()).hexdigest())
        self.assertEqual(self.m.verify_pair(self.mp4)["relation"], "root")

    def test_a_changed_mp4_breaks_the_pair(self) -> None:
        self.write_sidecar(hashlib.sha256(self.mp4.read_bytes()).hexdigest())
        self.mp4.write_bytes(self.mp4.read_bytes() + b"re-encoded")
        with self.assertRaises(self.m.MctxError) as caught:
            self.m.verify_pair(self.mp4)
        self.assertEqual(caught.exception.reason_code, "pair_broken")

    def test_take_without_sidecar_offers_nothing(self) -> None:
        with self.assertRaises(self.m.MctxError) as caught:
            self.m.verify_pair(self.mp4)
        self.assertEqual(str(caught.exception), "This take was made before continuation existed")
        self.assertEqual(caught.exception.reason_code, "no_sidecar")


class RelativeMotionTests(unittest.TestCase):
    def test_barely_moves_is_relative_to_the_source_take(self) -> None:
        m = _load()
        # fs-obvpm: every take of the dark static scene is below 1.0/255, the sources included.
        self.assertEqual(m.relative_motion(0.31, 0.86), {"motion_relative": 0.36, "barely_moves": True})
        self.assertEqual(m.relative_motion(0.58, 0.86), {"motion_relative": 0.674, "barely_moves": False})
        self.assertIsNone(m.relative_motion(0.5, 0))
        self.assertIsNone(m.relative_motion(None, 0.8))


if __name__ == "__main__":
    unittest.main()
