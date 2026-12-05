"""w41 img-b F7: the FLUX.3 edit upsampler reads real paragraph breaks and quotes, not literal backslash sequences.

The pinned system text (node 48) came from ComfyUI template 0.1.112 with every newline and quote escaped once too often
(7 literal ``\\n``, 20 ``\\"``, 0 newlines). It is now unescaped by exactly one level: 6 paragraph breaks, real quotes,
and the one ``\\n`` the text means (on-image line breaks are written as the two characters, like BFL's own i2i text).
A job stored under the previous pin (556918b2 / a85e210b) keeps decoding through workflow_pin_history.v1.json.
"""
from __future__ import annotations

import copy
import hashlib
import json
import unittest

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit_klein as klein

ROOT = repository_root()
KLEIN = "flux3-klein-sd-edit-v1"
OLD = ("556918b29fd41c39446756691d2a8bca448a76b7baf4650fe9184d7532db74a8",
       "a85e210bf111c875898c82a52420255e5e09204544c540607e0f320485855084")


class Flux3EditUpsamplerTextTests(unittest.TestCase):
    # The Klein fixture (modules, contract, adapter) of test_image_edit_klein, without re-running its tests.
    setUpClass = classmethod(klein.KleinAdapterTests.setUpClass.__func__)
    _snapshot = klein.KleinAdapterTests._snapshot

    def test_node_48_carries_real_newlines_and_quotes(self) -> None:
        graph = json.loads((ROOT / "workflows" / KLEIN / "workflow-api.json").read_bytes())
        text = graph["48"]["inputs"]["value"]
        self.assertEqual(text.count("\n"), 6)
        self.assertNotIn('\\"', text)
        self.assertEqual(text.count("\\"), 1)
        self.assertIn("with line breaks as \\n, and match", text)  # the literal the upsampler should write
        self.assertIn('(\"Remove the ...\", \"Change the ... to ...\"', text)
        self.assertTrue(text.startswith("You are the prompt upsampler of an image-editing model."))
        self.assertTrue(text.endswith("\n\nOutput only the instruction."))
        paragraphs = text.split("\n\n")
        self.assertEqual(len(paragraphs), 4)
        self.assertTrue(paragraphs[1].startswith("Pick the voice by task shape."))

    def test_the_upsampler_on_compile_sends_that_text(self) -> None:
        adapter = self.k.Flux3KleinEditAdapter(None)
        compiled = adapter.compile_graph(self._snapshot(enhancer=True))
        self.assertEqual(compiled["47"]["inputs"]["system_prompt"], ["48", 0])
        self.assertEqual(compiled["48"]["inputs"]["value"].count("\n"), 6)

    def test_a_job_stored_under_the_previous_pin_still_decodes(self) -> None:
        snap = self._snapshot(enhancer=True)
        self.assertNotEqual((snap["capability_manifest_sha256"], snap["api_graph_sha256"]), OLD)
        old = copy.deepcopy(snap)
        old["capability_manifest_sha256"], old["api_graph_sha256"] = OLD
        self.assertEqual(self.image_contract.validate_snapshot(copy.deepcopy(old)), self.image_contract.canonical_bytes(old))
        self.assertIn(OLD, self.c.edit_pins(KLEIN))
        bad = copy.deepcopy(snap)
        bad["capability_manifest_sha256"] = "0" * 64
        with self.assertRaises(Exception):
            self.image_contract.validate_snapshot(bad)

    def test_the_pin_files_hash_to_the_contract(self) -> None:
        root = ROOT / "workflows" / KLEIN
        self.assertEqual(hashlib.sha256((root / "workflow-api.json").read_bytes()).hexdigest(), self.k.GRAPH_SHA256)
        self.assertEqual(hashlib.sha256((root / "manifest.json").read_bytes()).hexdigest(), self.k.CAPABILITY_SHA256)
        self.assertNotEqual((self.k.CAPABILITY_SHA256, self.k.GRAPH_SHA256), OLD)


if __name__ == "__main__":
    unittest.main()
