"""Fake LaMa runner (same JSON protocol as inpaint_core/lama_runner.py, no torch): fills the mask with (10, 200, 30)."""
import base64
import io
import json
import sys

import numpy as np
from PIL import Image

req = json.loads(sys.stdin.read())
assert req["schema"] == "studio.inpaint-runner-request/1"
img = np.asarray(Image.open(io.BytesIO(base64.b64decode(req["image_png_b64"]))).convert("RGB")).copy()
msk = np.asarray(Image.open(io.BytesIO(base64.b64decode(req["mask_png_b64"]))).convert("L")) > 127
img[msk] = (10, 200, 30)
out = io.BytesIO()
Image.fromarray(img, "RGB").save(out, format="PNG")
sys.stdout.write(json.dumps({"schema": "studio.inpaint-runner-result/1", "image_png_b64": base64.b64encode(out.getvalue()).decode(),
                             "width": img.shape[1], "height": img.shape[0], "device": req["device"], "wall_ms": 1}))
