"""Re-pin the H3 manifest / API SHA-256 constants after scripts/h3-mctx-graphs.py + h3-schema-fingerprint.py --write.

    python scripts/h3-repin.py            # rewrite the constants in place
    python scripts/h3-repin.py --check    # exit 1 when a constant differs from the files
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / "backend" / "film-suite" / "dashboard" / "generation"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def pins():
    w = ROOT / "workflows"
    out = []
    t2v = w / "minimax-h3-t2v"
    out.append((GEN / "workflow_manifest.py", r'(_EXPECTED_API_SHA256 = ")[0-9a-f]{64}', sha(t2v / "workflow-api.json")))
    out.append((GEN / "workflow_manifest.py", r'(_EXPECTED_MANIFEST_SHA256 = ")[0-9a-f]{64}', sha(t2v / "manifest.json")))
    for const, target in (("FRAMES_TARGET_ID", "minimax-h3-frames-v1"), ("REFERENCES_TARGET_ID", "minimax-h3-references-v1")):
        out.append((GEN / "h3_conditioning.py", r'(    %s: \{\s+"manifest_sha256": ")[0-9a-f]{64}' % const, sha(w / target / "manifest.json")))
        out.append((GEN / "h3_conditioning.py", r'(    %s: \{\s+"manifest_sha256": "[0-9a-f]{64}",\s+"api_sha256": ")[0-9a-f]{64}' % const,
                    sha(w / target / "workflow-api.json")))
    for const, target in (("EXTEND_TARGET_ID", "minimax-h3-extend-mctx-v1"), ("PREPEND_TARGET_ID", "minimax-h3-prepend-mctx-v1"),
                          ("BRIDGE_TARGET_ID", "minimax-h3-bridge-mctx-v1")):
        out.append((GEN / "h3_continuation.py", r'(    %s: \{"manifest_sha256": ")[0-9a-f]{64}' % const, sha(w / target / "manifest.json")))
        out.append((GEN / "h3_continuation.py", r'(    %s: \{"manifest_sha256": "[0-9a-f]{64}",\s+"api_sha256": ")[0-9a-f]{64}' % const,
                    sha(w / target / "workflow-api.json")))
    return out


def main(argv):
    check = "--check" in argv
    drift = 0
    for path, pattern, value in pins():
        text = path.read_bytes().decode("utf-8")
        match = re.search(pattern, text)
        if match is None:
            raise SystemExit(f"{path.name}: pin pattern not found: {pattern}")
        current = text[match.end() - 64:match.end()]
        if current != value:
            drift += 1
            print(f"{path.name}: {current[:12]} -> {value[:12]}")
            if not check:
                text = text[:match.end() - 64] + value + text[match.end():]
                path.write_bytes(text.encode("utf-8"))
    return 1 if (check and drift) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
