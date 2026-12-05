"""w34-sec item 5 (scan finding 20): the ComfyUI output descriptor check refuses NUL, backslashes and '..' subfolders.

Both gates (_v4_output_descriptor at poll time, comfy_stream_output_v4 before /view) tested for the 4-character text
"\\x00" and a DOUBLE backslash, because their literals were double-escaped: a real NUL, a single backslash and a '..'
subfolder passed and went to ComfyUI's /view as the query. Now both use real literals, and a subfolder is one plain
folder name or empty: never '.', '..', absolute, a drive, or with a separator.
"""
from __future__ import annotations

import asyncio
import importlib
import unittest

from tests.backend.test_comfy_enriched_descriptor import _PACKAGE_NAME, _load_package

MANIFEST = {"output": {"node_id": "92", "accepted_keys": ["videos"], "required_folder_type": "output", "extension": ".mp4"}}
BAD_SUBFOLDERS = ["..", ".", "..\\..", "video\\..", "a\\b", "\\abs", "C:", "C:x", "vid\x00eo", "video/.."]
BAD_FILENAMES = ["out\x00.mp4", "a\\out.mp4"]


class DescriptorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.comfy = importlib.import_module(f"{_PACKAGE_NAME}.comfyui_provider")

    def _poll(self, **desc):
        entry = {"outputs": {"92": {"videos": [{"filename": "take_00001.mp4", "subfolder": "video", "type": "output", **desc}]}}}
        return self.comfy._v4_output_descriptor(entry, MANIFEST)

    def _stream(self, **desc):
        sent = []

        class Client:
            async def stream_view_to_sink(self, output_ref, **_kwargs):
                sent.append(output_ref)
                raise AssertionError("an invalid descriptor reached /view")

        identity = {"filename": "out.mp4", "subfolder": "video", "type": "output", **desc}
        asyncio.run(self.comfy.comfy_stream_output_v4(client=Client(), output_identity=identity, sink=object()))
        return sent

    def test_poll_refuses_bad_subfolders_and_filenames(self) -> None:
        for subfolder in BAD_SUBFOLDERS:
            with self.subTest(subfolder=subfolder), self.assertRaises(ValueError):
                self._poll(subfolder=subfolder)
        for filename in BAD_FILENAMES:
            with self.subTest(filename=filename), self.assertRaises(ValueError):
                self._poll(filename=filename)

    def test_stream_refuses_bad_subfolders_and_filenames_before_the_client(self) -> None:
        for subfolder in BAD_SUBFOLDERS:
            with self.subTest(subfolder=subfolder), self.assertRaises(ValueError):
                self._stream(subfolder=subfolder)
        for filename in BAD_FILENAMES:
            with self.subTest(filename=filename), self.assertRaises(ValueError):
                self._stream(filename=filename)

    def test_a_plain_or_empty_subfolder_still_passes(self) -> None:
        self.assertEqual(self._poll(subfolder="video")["subfolder"], "video")
        self.assertEqual(self._poll(subfolder="")["subfolder"], "")
        self.assertEqual(self._poll(subfolder="fs-stems.v2")["subfolder"], "fs-stems.v2")


if __name__ == "__main__":
    unittest.main()
