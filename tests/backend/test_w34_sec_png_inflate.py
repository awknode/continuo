"""w34-sec item 6 (scan finding 26): a PNG's image data is inflated with a bound, never unbounded.

_png_facts knew the exact decoded length from IHDR ((width*channels+1)*height) but called zlib.decompress(idat), which
materialises the whole stream before the length check: a 1 MiB IDAT of zeros inflating to ~1 GiB was allocated before
the PNG was refused. Now the stream is inflated with zlib.decompressobj().decompress(idat, expected + 1): more than the
expected length (output beyond it, or input left over) is png-decode, a short or broken stream stays refused.
"""
from __future__ import annotations

import importlib
import struct
import unittest
import zlib
from unittest import mock

from tests.backend.test_image_contract import _PACKAGE_NAME, _chunk, _load_package, _png


def _bomb(width: int, height: int, inflated: int) -> bytes:
    """A valid IHDR (RGB) whose IDAT inflates to ``inflated`` bytes of zeros."""
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    stream = zlib.compressobj(9)
    chunk = b"\x00" * (1 << 20)
    body = b"".join(stream.compress(chunk) for _ in range(inflated // len(chunk))) + stream.flush()
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", body) + _chunk(b"IEND", b"")


class BoundedInflateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")

    def _facts_guarded(self, data: bytes, expected: int):
        """Run _png_facts with zlib.decompress forbidden and every decompressobj output measured."""
        largest = []
        real = zlib.decompressobj

        class Measured:
            def __init__(self, *args, **kwargs):
                self._inner = real(*args, **kwargs)

            def decompress(self, data, max_length=0):
                if max_length <= 0 or max_length > expected + 1:
                    raise AssertionError(f"unbounded inflate (max_length={max_length}, expected {expected})")
                out = self._inner.decompress(data, max_length)
                largest.append(len(out))
                return out

            def __getattr__(self, name):
                return getattr(self._inner, name)

        with mock.patch.object(self.contract.zlib, "decompress", side_effect=AssertionError("zlib.decompress is unbounded")), \
                mock.patch.object(self.contract.zlib, "decompressobj", Measured):
            try:
                return self.contract._png_facts(data), largest
            except self.contract.ContractError as exc:
                return exc, largest

    def test_a_png_that_inflates_far_beyond_its_size_is_refused_with_a_bounded_inflate(self) -> None:
        width = height = 64
        expected = (width * 3 + 1) * height
        result, largest = self._facts_guarded(_bomb(width, height, 64 << 20), expected)
        self.assertIsInstance(result, self.contract.ContractError, result)
        self.assertEqual(str(result.args[0]) if result.args else str(result), "png-decode")
        self.assertTrue(largest and max(largest) <= expected + 1, largest)

    def test_a_valid_png_still_validates_with_the_same_facts(self) -> None:
        data = _png(1024, 1024)
        before = self.contract._png_facts(data)
        result, largest = self._facts_guarded(data, (1024 * 3 + 1) * 1024)
        self.assertEqual(result, before)
        self.assertEqual(max(largest), (1024 * 3 + 1) * 1024)

    def test_a_short_or_broken_stream_stays_refused(self) -> None:
        ihdr = struct.pack(">IIBBBBB", 16, 16, 8, 2, 0, 0, 0)
        short = zlib.compress(b"\x00" * 10)
        for idat, code in ((short, "png-decode"), (b"not zlib", "png-data")):
            data = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")
            with self.subTest(code=code), self.assertRaises(self.contract.ContractError) as caught:
                self.contract._png_facts(data)
            self.assertIn(code, str(caught.exception))


if __name__ == "__main__":
    unittest.main()
