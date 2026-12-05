"""Record (or check) the node-schema fingerprint of the pinned local H3 targets.

    python scripts/h3-schema-fingerprint.py --capture       # GET /object_info from the live ComfyUI into the fixture
    python scripts/h3-schema-fingerprint.py --write         # write schema_fingerprint into the three manifests
    python scripts/h3-schema-fingerprint.py --check         # exit 1 when a manifest differs from the fixture

The fixture ``tests/backend/fixtures/h3/object_info_pinned_<version>.json`` is
the read-only ``/object_info`` answer for every class the three pinned graphs
use (GET only; nothing is queued).  File lists (models, uploaded inputs) are
cut to the pinned files: the fingerprint never records them, /models checks
model files.  ``tests/backend/test_h3_runtime_policy.py`` re-derives every
fingerprint from the fixture, so a manifest cannot drift silently.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("minimax-h3-t2v", "minimax-h3-frames-v1", "minimax-h3-references-v1", "minimax-h3-finish-v1",
           # lane fs-obvb: the take-pair save node and the three continuation targets
           "minimax-h3-extend-mctx-v1", "minimax-h3-prepend-mctx-v1", "minimax-h3-bridge-mctx-v1")
FIXTURE = ROOT / "tests" / "backend" / "fixtures" / "h3" / "object_info_pinned_0.41.0.json"
ORIGIN = "http://127.0.0.1:8188"
# Inputs whose live options are the user's files: kept to the pinned names only.
FILE_LISTS = {
    ("UNETLoader", "unet_name"), ("CLIPLoader", "clip_name"), ("VAELoader", "vae_name"),
    ("LoraLoaderModelOnly", "lora_name"), ("ModelPatchLoader", "name"), ("LoadImage", "image"), ("LoadVideo", "file"),
    ("LoadAudio", "audio"), ("H3LoadMCtx", "clip"),
    # lane w1-h3: the finishing models
    ("MinimaxH3LatentUpscaler3D", "model_name"), ("FrameInterpolationModelLoader", "model_name"),
}


def _policy():
    spec = importlib.util.spec_from_file_location(
        "h3_runtime_policy_script", ROOT / "backend" / "film-suite" / "dashboard" / "generation" / "runtime_policy.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _read(target: str) -> tuple[dict, dict, bytes]:
    directory = ROOT / "workflows" / target
    raw = (directory / "manifest.json").read_bytes()
    return json.loads(raw), json.loads((directory / "workflow-api.json").read_text(encoding="utf-8")), raw


def _dump(manifest: dict, raw: bytes) -> bytes:
    text = json.dumps(manifest, indent=2, ensure_ascii=False)
    return (text + ("\n" if raw.endswith(b"\n") else "")).encode("utf-8")


def _trim(info: dict, pinned: set[str]) -> dict:
    for class_type, node in info.items():
        for part in ("required", "optional"):
            section = (node.get("input") or {}).get(part) or {}
            for name, spec in section.items():
                if (class_type, name) not in FILE_LISTS or not isinstance(spec, list) or not spec:
                    continue
                if isinstance(spec[0], list):
                    spec[0] = [value for value in spec[0] if value in pinned]
                elif len(spec) > 1 and isinstance(spec[1], dict) and isinstance(spec[1].get("options"), list):
                    spec[1]["options"] = [value for value in spec[1]["options"] if value in pinned]
    return info


def capture() -> None:
    classes, pinned = set(), set()
    for target in TARGETS:
        manifest, graph, _ = _read(target)
        classes |= {node["class_type"] for node in graph.values()}
        pinned |= {model["filename"] for model in manifest["models"].values()}
    info: dict = {}
    for class_type in sorted(classes):
        with urllib.request.urlopen(f"{ORIGIN}/object_info/{urllib.parse.quote(class_type)}", timeout=30) as response:
            info.update(json.load(response))
    FIXTURE.write_text(json.dumps(_trim(info, pinned), indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
    print(f"captured {len(info)} classes -> {FIXTURE.relative_to(ROOT)}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--capture", action="store_true")
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    if args.capture:
        capture()
        return 0
    policy = _policy()
    info = json.loads(FIXTURE.read_text(encoding="utf-8"))
    drift = 0
    for target in TARGETS:
        manifest, graph, raw = _read(target)
        fingerprint = policy.derive_fingerprint(graph, manifest, info)
        if args.check:
            if manifest.get("schema_fingerprint") != fingerprint:
                drift += 1
                print(f"{target}: schema_fingerprint differs from {FIXTURE.name}")
            continue
        updated = {}
        for key, value in manifest.items():  # keep key order; the fingerprint follows required_classes
            if key == "schema_fingerprint":
                continue
            updated[key] = value
            if key == "required_classes":
                updated["schema_fingerprint"] = fingerprint
        updated["runtime_compatibility"]["policy"] = policy.SCHEMA_VERIFIED
        (ROOT / "workflows" / target / "manifest.json").write_bytes(_dump(updated, raw))
        print(f"{target}: {len(fingerprint['nodes'])} classes written")
    return 1 if drift else 0


if __name__ == "__main__":
    sys.exit(main())
