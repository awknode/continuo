"""Lane w45-s21: how long does publishing a finished picture block the request's event loop?

Measures, with the real composition root, ledger and ingestor on a temp project (only the provider is faked, never
ComfyUI):
  1. ``ingest_and_publish`` for random-noise PNGs of 2, 16 and 33 MP (noise, so compression does not hide the size),
     N runs each: median and max;
  2. one Jobs list call publishing 4 x 16 MP, and the largest gap of a heartbeat task on the same loop (it timestamps
     every 10 ms with ``asyncio.sleep``): how long a concurrent cheap request would wait.

Run from the repository root with the backend test environment (LOCALAPPDATA pointing at a temp folder):
    python scripts/picture_publication_timing.py [--runs 5]
A measurement, not a test: it asserts nothing about the numbers. Two harness patches, both outside the timed work:
a 33 MP job is submitted past Krea's render_spec bound of 4096 a side (a 33 MP picture comes from an upscale;
the ledger's own bound still applies), and the list's run cap is raised to 4 so one call publishes 4 separately submitted pictures (a Generate x 4
run does the same through its run members).
"""
from __future__ import annotations

import argparse
import asyncio
import importlib
import json
import os
import statistics
import struct
import sys
import time
import zlib
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

SIZES = {"2MP": (1920, 1080), "16MP": (4096, 4096), "33MP": (7680, 4320)}


def noise_png(width: int, height: int) -> bytes:
    row = width * 3 + 1
    raw = bytearray(os.urandom(row * height))
    raw[0::row] = bytes(height)  # filter byte 0 on every row
    def chunk(kind: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 1)) + chunk(b"IEND", b"")


def scene():
    from tests.backend import test_image_ready_collect as rc

    class Scene(rc.ReadyCollectTests):
        def runTest(self) -> None:  # pragma: no cover - not a test
            pass

    Scene.setUpClass()
    case = Scene()
    case.setUp()
    return case


def ms(values: list[float]) -> dict[str, float]:
    return {"median_ms": round(statistics.median(values) * 1000, 1), "max_ms": round(max(values) * 1000, 1)}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=5)
    args = parser.parse_args()
    case = scene()
    try:
        ingestor = case.handoff(case.project_scope).result_services()[0].ingestor
        spec_module = importlib.import_module(type(ingestor).__module__.rsplit(".", 1)[0] + ".krea2_render_spec")
        real_spec = spec_module.validate_spec

        def any_size(value, **kwargs):
            # Krea's render_spec stops at 4096 a side; a 33 MP picture comes from an upscale. Only that bound is
            # lifted here (the ledger's own bound, 16384 a side and 64 MP, still applies).
            if type(value) is dict and max(value.get("width", 0), value.get("height", 0)) > 4096:
                return dict(real_spec({**value, "width": 1024, "height": 1024}, **kwargs),
                            width=value["width"], height=value["height"])
            return real_spec(value, **kwargs)

        route = case.api.image_producer_submit
        request_type = case.api.ImageProducerSubmitRequest

        def submit(prompt: str, width: int, height: int) -> str:
            fields = {"schema_": "studio.image-producer-operation/1", "kind": "image_producer_submit",
                      "owner_scope": case.project_scope, "operation_id": "imgop_" + os.urandom(16).hex(),
                      "prompt": prompt, "seed": 42, "width": width, "height": height, "render_spec": None,
                      "context_id": None, "work_id": None, "revision_id": None, "shot_id": None,
                      "bridge_action_id": None}
            # Past 4096 a side the request model refuses (Krea's bound): built unchecked; the submit route is the same.
            request = request_type.model_construct(**fields)
            body = asyncio.run(route(request))
            assert "error" not in body, body
            job_id = body["image_producer_job_id"]
            job = asyncio.run(case.handoff(case.project_scope).producer_coordinator().status(job_id))
            assert job["state"] == "ready", job
            return job_id

        durations: list[float] = []
        real_publish = ingestor.ingest_and_publish

        def timed(*a, **k):
            t0 = time.perf_counter()
            try:
                return real_publish(*a, **k)
            finally:
                durations.append(time.perf_counter() - t0)

        result: dict[str, object] = {"runs": args.runs}
        with mock.patch.object(spec_module, "validate_spec", any_size), \
                mock.patch.object(ingestor, "ingest_and_publish", timed):
            for label, (w, h) in SIZES.items():
                type(case).png = noise_png(w, h)
                durations.clear()
                for i in range(args.runs):
                    job_id = submit(f"{label} {i}", w, h)
                    rows = case.listed(case.project_scope)
                    assert rows[job_id]["raw_state"] == "published", (rows[job_id], case.api._READY_COLLECT_FAILED)
                result[label] = {"bytes": len(type(case).png), **ms(durations)}

            # One Jobs list call publishing 4 x 16 MP, with a heartbeat on the same loop.
            type(case).png = noise_png(*SIZES["16MP"])
            jobs = [submit(f"four {i}", *SIZES["16MP"]) for i in range(4)]
            durations.clear()
            import httpx

            async def listing():
                beats: list[float] = []
                stop = asyncio.Event()

                async def heartbeat():
                    while not stop.is_set():
                        beats.append(time.perf_counter())
                        await asyncio.sleep(0.01)
                beat = asyncio.ensure_future(heartbeat())
                await asyncio.sleep(0.05)
                transport = httpx.ASGITransport(app=case.app)
                async with httpx.AsyncClient(transport=transport, base_url="http://t", timeout=120) as client:
                    t0 = time.perf_counter()
                    body = (await client.post("/jobs/list", json={"schema": "studio.jobs-list/1",
                                                                  "owner_scope": case.project_scope})).json()
                    took = time.perf_counter() - t0
                stop.set(); await beat
                gaps = [b - a for a, b in zip(beats, beats[1:])]
                return body, took, max(gaps)
            with mock.patch.object(case.api, "_READY_COLLECT_PER_CALL", 4):
                body, took, gap = asyncio.run(listing())
            states = {r["job_id"]: r["raw_state"] for r in body["jobs"] if r["job_id"] in jobs}
            assert set(states.values()) == {"published"}, states
            result["list_4x16MP"] = {"call_ms": round(took * 1000, 1), "largest_loop_gap_ms": round(gap * 1000, 1),
                                     "publications": len(durations), **ms(durations)}
        print(json.dumps(result))
    finally:
        case.doCleanups()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
