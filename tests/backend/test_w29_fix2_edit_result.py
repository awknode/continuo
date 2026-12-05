"""Lane w29-fix2 (P1 IMG-221). The owner, 3/3 on Install 133: Image > Edit > Generative restyle in a Sky mask on a
2912 x 2912 picture (qwen-image-2.1). ComfyUI finished, but GET /image/edit/result never answered within the desktop's
60 s; every repeat (Regenerate, the panel's next fetch) started another stitch. Measured on 97a7a88c (this machine):
stitch() of a 2912^2 Sky restyle = 100 s, almost all of it in local_colour's wide Gaussians (sigma 40 / 120, scipy
correlate1d is O(sigma) per pixel).

Reference: Photoshop / GIMP / OpenCV blur wide radii on an image pyramid; Lightroom renders a heavy result once in the
background and shows it when ready. Required: the result of a 2912^2 edit well under 60 s, built once per variant
(concurrent GETs share it, a restart serves the stored answer), a GET that never hangs (202 result_building, retryable)
and other routes answering meanwhile. Red on 97a7a88c, green on HEAD.
"""
from __future__ import annotations

import asyncio
import io
import time
import unittest
from unittest import mock

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules
from tests.backend import test_w25_sky_composite as SKY


def _png(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a).save(buf, "PNG")
    return buf.getvalue()


class WideBlurTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Modules.load()._edit_service_module

    def test_local_colour_matches_the_direct_filter(self) -> None:
        # The fast path for wide sigmas gives the same smooth local colour as the direct filter (within 1.5 of 255).
        from scipy import ndimage
        rng = np.random.default_rng(4)
        img = ndimage.gaussian_filter(rng.uniform(0, 255, (600, 700, 3)), (6, 6, 0))
        weight = (rng.uniform(0, 1, (600, 700)) > 0.4).astype(np.float64)
        weight[:, 300:330] = 0.0  # a gap the colour must bridge
        fast = self.s.local_colour(img, weight)

        def direct(img, weight, sigmas=(4.0, 12.0, 40.0, 120.0)):
            out = have = None
            for sigma in sigmas:
                den = ndimage.gaussian_filter(weight, sigma)
                num = np.stack([ndimage.gaussian_filter(img[..., c] * weight, sigma) for c in range(3)], -1)
                col = num / np.maximum(den, 1e-6)[..., None]
                if out is None:
                    out, have = col, den
                    continue
                k = np.clip(have / 0.05, 0.0, 1.0)[..., None]
                out = k * out + (1.0 - k) * col
                have = np.maximum(have, den)
            return out

        ref = direct(img, weight)
        self.assertLess(float(np.abs(fast - ref).max()), 1.5)
        self.assertLess(float(np.abs(fast - ref).mean()), 0.2)

    def test_a_2912_sky_restyle_stitches_well_under_60_s(self) -> None:
        api = Modules.load()
        c, s = api._edit_contract_module(), api._edit_service_module
        src, mask, model = SKY._picture()
        n = 2912
        src = np.asarray(Image.fromarray(src).resize((n, n), Image.BILINEAR))
        mask = np.asarray(Image.fromarray(mask).resize((n, n), Image.NEAREST))
        model = np.asarray(Image.fromarray(model).resize((n, n), Image.BILINEAR))
        intent = c.normalize_request({"operation": "restyle", "prompt": "a stormy violet evening sky", "options": {"sky": {}},
                                      "model": {"family": "qwen-image-2.1"}})
        # Responsiveness: another thread (an asyncio loop serving the other routes) must get the GIL at least every second
        # while the stitch runs in its worker thread (measured base 0.26 s, so the stitch never blocked the loop by itself).
        import threading
        gaps, stop = [], threading.Event()

        def tick():
            last = time.perf_counter()
            while not stop.is_set():
                time.sleep(0.01)
                now = time.perf_counter(); gaps.append(now - last); last = now
        # Lane w45-s12 item 4: the work, not the wall clock. The cost IMG-221 removed is the wide Gaussians (scipy
        # correlate1d, one tap per pixel per kernel sample and axis); count those taps for the stitch only. A wall-clock
        # bound measured the machine (34-47 s on the same code under load).
        from scipy import ndimage
        real_gaussian, taps = ndimage.gaussian_filter, [0]

        def counted(x, sigma, *args, **kwargs):
            truncate = float(kwargs.get("truncate", 4.0))
            sigmas = sigma if isinstance(sigma, (tuple, list)) else [sigma] * np.ndim(x)
            taps[0] += int(np.size(x)) * sum(2 * int(truncate * float(sg) + 0.5) + 1 for sg in sigmas if float(sg) > 0)
            return real_gaussian(x, sigma, *args, **kwargs)

        ticker = threading.Thread(target=tick); ticker.start()
        try:
            with mock.patch.object(ndimage, "gaussian_filter", counted):
                out = s.stitch(_png(src), _png(mask), _png(model), [0, 0, n, n], color_match=intent["color_match"], neutral=False, **c.paste_for(intent))
        finally:
            stop.set(); ticker.join()
        self.assertLess(max(gaps), 1.0, f"another thread waited {max(gaps):.2f} s for the GIL")
        # the Sky composite lights the foreground too (Photoshop's Lighting), so only the size and the sky facts are checked here
        self.assertEqual(Image.open(io.BytesIO(out["patch_png"])).size, (n, n))
        self.assertEqual(out["sky"].get("version"), 2)
        # Measured (w45-s12, this machine, alone): HEAD 2716 taps per pixel in 34 s; the old direct path (no shrunk grid,
        # NCONV_DIRECT_SIGMA = inf) 43672 taps per pixel in 94 s. The former 45 s bound was 45/34 of HEAD; the same ratio
        # in work is 3600 taps per pixel, and the old path is 12 times over it.
        per_pixel = taps[0] / (n * n)
        self.assertLess(per_pixel, 3600, f"stitch of a 2912^2 Sky restyle ran {per_pixel:.0f} Gaussian taps per pixel")


class ResultBuildTest(unittest.IsolatedAsyncioTestCase):
    """The route's build sharing, stored answer and 202 bound, on the route module's own helpers."""

    async def asyncSetUp(self) -> None:
        self.api = Modules.load()
        self.api._EDIT_RESULT_CACHE.clear()
        if not hasattr(self.api, "_EDIT_RESULT_BUILDS"):
            self.fail("no shared result build (IMG-221): every GET stitches again")
        self.api._EDIT_RESULT_BUILDS.clear()

        class Store:
            def __init__(self):
                self.kept = {}

            def put_result(self, key, body):
                self.kept[key] = body

            def result(self, key):
                return self.kept.get(key)

        self.store = Store()

    async def test_concurrent_gets_share_one_build_and_the_loop_stays_free(self) -> None:
        builds = []

        async def build():
            builds.append(1)
            await asyncio.to_thread(time.sleep, 0.6)  # the stitch, off the loop
            return {"schema": "studio.image-edit-result/1", "n": len(builds)}

        started = time.perf_counter()
        ticks = []

        async def other_route():  # another route on the same loop while the result is built
            for _ in range(5):
                t = time.perf_counter()
                await asyncio.sleep(0.05)
                ticks.append(time.perf_counter() - t)

        a, b, _ = await asyncio.gather(self.api._edit_result_shared("j|0", build, self.store),
                                       self.api._edit_result_shared("j|0", build, self.store), other_route())
        self.assertEqual(len(builds), 1)
        self.assertEqual(a, b)
        self.assertLess(max(ticks), 1.0)
        self.assertLess(time.perf_counter() - started, 5.0)
        # stored: a later GET (another process after a restart) is served without a build
        self.assertEqual(self.store.result("j|0"), a)
        self.assertIn("j|0", self.api._EDIT_RESULT_CACHE)

    async def test_a_get_never_waits_past_the_bound(self) -> None:
        release = asyncio.Event()

        async def build():
            await release.wait()
            return {"schema": "studio.image-edit-result/1"}

        with mock.patch.object(self.api, "_EDIT_RESULT_WAIT_SECONDS", 0.2):
            t0 = time.perf_counter()
            first = await self.api._edit_result_shared("k|0", build, self.store)
            self.assertLess(time.perf_counter() - t0, 2.0)
        self.assertEqual(first.status_code, 202)
        self.assertIn(b'"result_building"', first.body)
        self.assertIn(b'"retryable":true', first.body)
        release.set()
        second = await self.api._edit_result_shared("k|0", build, self.store)  # the panel's next fetch gets the build
        self.assertEqual(second, {"schema": "studio.image-edit-result/1"})

    async def test_a_failed_build_is_tried_again_by_the_next_get(self) -> None:
        calls = []

        async def build():
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("disk hiccup")
            return {"schema": "studio.image-edit-result/1"}

        with self.assertRaises(RuntimeError):
            await self.api._edit_result_shared("f|0", build, self.store)
        self.assertEqual(await self.api._edit_result_shared("f|0", build, self.store), {"schema": "studio.image-edit-result/1"})


class StoredResultTest(unittest.TestCase):
    def test_edit_store_keeps_a_result_on_disk(self) -> None:
        import tempfile
        s = Modules.load()._edit_service_module
        with tempfile.TemporaryDirectory() as tmp:
            store = s.EditStore(tmp)
            self.assertIsNone(store.result("job|0"))
            store.put_result("job|0", {"schema": "studio.image-edit-result/1", "patch": {"png_b64": "AA=="}})
            again = s.EditStore(tmp)  # a restart
            self.assertEqual(again.result("job|0")["patch"]["png_b64"], "AA==")
            self.assertIsNone(again.result("job|1"))


if __name__ == "__main__":
    unittest.main()
