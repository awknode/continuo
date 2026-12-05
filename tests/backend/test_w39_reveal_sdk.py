"""w39-p2-tester item 3: "Show in folder" goes through the Hermes SDK verb (ctx.os.revealPath), never the raw bridge.

Hermes' plugin SDK (apps/desktop/src/contrib/plugin.ts) offers ``ctx.os.revealPath(path) -> Promise<boolean>``. The
renderer keeps exactly one door: ``shared/api/runtime.js`` (``revealPath``) calls the verb. Changed by w39-p4-fix (the
fact moved on purpose in w39-p4-sdk, 988a59e8): the SDK doors live in the leaf ``shared/api/sdk-doors.js`` (an import of
runtime.js from shared/util made a module cycle), so the presence probe ``canRevealPath`` is there and nowhere else, and
it never calls the verb. Any other module that touches ``.revealPath`` (code or comment) reaches past the door.
"""
from __future__ import annotations

import re
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "desktop" / "film-suite" / "src"
DOOR = "shared/api/runtime.js"
PROBE = "shared/api/sdk-doors.js"


def test_only_the_runtime_door_touches_reveal_path():
    offenders = []
    for path in sorted(SRC.rglob("*.js")):
        rel = path.relative_to(SRC).as_posix()
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"\.revealPath\b", line) and rel not in (DOOR, PROBE):
                offenders.append(f"{rel}:{number}")
    assert offenders == []


def test_the_probe_only_asks_whether_the_verb_exists():
    lines = [line.strip() for line in (SRC / PROBE).read_text(encoding="utf-8").splitlines() if re.search(r"\.revealPath\b", line)]
    code = [line for line in lines if not line.startswith(("/**", "*", "//"))]
    assert code == ["const canRevealPath = () => Boolean(os && typeof os.revealPath === 'function')"]
    assert not re.search(r"\.revealPath\s*\(", (SRC / PROBE).read_text(encoding="utf-8"))
    assert "hermesDesktop" not in (SRC / PROBE).read_text(encoding="utf-8")


def test_the_runtime_door_uses_the_sdk_verb():
    text = (SRC / DOOR).read_text(encoding="utf-8")
    assert "os.revealPath(path)" in text and "canRevealPath()" in text
    assert re.search(r"import \{[^}]*\bcanRevealPath\b[^}]*\} from \"\./sdk-doors\.js\"", text)
    assert "hermesDesktop" not in text
