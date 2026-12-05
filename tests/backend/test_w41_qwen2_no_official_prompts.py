"""w41-qwen2 item 1: Continuo ships no Qwen PE system prompt (owner decision: no third-party model material in the repo).

Qwen's two official system prompts (QwenLM/Qwen-Image-2.1 prompt_rewrite/prompts/system_prompt_{t2i,edit}.txt, the
system_prompt.txt of the PE-T2I / PE-I2I checkpoints) are part of what the rewriter weights were trained on and are
treated like weights: they live on the artist's machine next to the checkpoint, never in this repository. This test
fails when any tracked file (code, data, goldens, tests, docs) carries either text or a line of it, raw or as a JSON
string. The texts are identified by sha256 only, never quoted: the file hashes, the hashes of the stripped texts the
adapter pins, and fixtures/qwen-pe-official-line-sha256.txt (sha256 of every line of 40 characters or more of either
text, stripped). A file named like the lane-qwen data files fails too.
"""
from __future__ import annotations

import hashlib
import json
import subprocess

from tests.backend.helpers import repository_root

ROOT = repository_root()
LINE_HASHES = ROOT / "tests/backend/fixtures/qwen-pe-official-line-sha256.txt"
MIN_LINE = 40
WHOLE = {
    # file as published (t2i 10045 bytes, edit 18344 bytes) and the stripped text the adapter pins
    "a77c9a06c59b120741141d9514b95682bb8761d02bec49ca61def7b2b3d9fb99", "7950572bdd4c8350b6bddd38c7af74c517d77799c8b9e2572aa6bbd5e9e7de73",
    "e378fea686a1431581ba4c654d332ae96adad633f144ae738ec8ce9c4fd66439", "f2676789fdfcc427f9f314df0d01d3f3f2526b79aaa026274b3f493387a7940b",
}
NAMES = ("qwen_pe_system_prompt_t2i", "qwen_pe_system_prompt_edit", "system_prompt_t2i.txt", "system_prompt_edit.txt")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True, timeout=120).stdout
    return [name for name in out.decode("utf-8").split("\0") if name]


def _candidate_lines(text: str):
    """Every line of the file, and every line of every JSON string in it (the goldens hold the text escaped)."""
    yield from text.splitlines()
    if '\\n' in text:
        try:
            value = json.loads(text)
        except ValueError:
            value = None
        stack = [value]
        while stack:
            item = stack.pop()
            if isinstance(item, dict):
                stack.extend(item.values())
            elif isinstance(item, list):
                stack.extend(item)
            elif isinstance(item, str) and "\n" in item:
                yield from item.splitlines()


def carriers(files, read, lines: set[str] | None = None) -> list[str]:
    lines = set(LINE_HASHES.read_text(encoding="utf-8").split()) if lines is None else lines
    hits = []
    for name in files:
        if any(part in name.replace("\\", "/").rsplit("/", 1)[-1] for part in NAMES):
            hits.append(f"{name} (name)")
            continue
        data = read(name)
        if data is None:
            continue
        if _sha(data) in WHOLE or _sha(data.replace(b"\r\n", b"\n").strip()) in WHOLE:
            hits.append(f"{name} (whole text)")
            continue
        text = data.decode("utf-8", "replace")
        for line in _candidate_lines(text):
            line = line.strip()
            if len(line) >= MIN_LINE and _sha(line.encode("utf-8")) in lines:
                hits.append(f"{name} (line)")
                break
    return hits


def _read(name: str) -> bytes | None:
    try:
        return (ROOT / name).read_bytes()
    except OSError:
        return None


def test_the_line_list_is_the_two_texts_by_hash_only():
    lines = LINE_HASHES.read_text(encoding="utf-8").split()
    assert len(lines) == 219 and len(set(lines)) == 219 and all(len(h) == 64 for h in lines)


def test_no_tracked_file_carries_qwens_system_prompts():
    files = [name for name in _tracked() if name != LINE_HASHES.relative_to(ROOT).as_posix()]
    assert len(files) > 1000
    assert carriers(files, _read) == []


def test_the_check_finds_a_carrier():
    """The detector itself: a listed line is caught raw and JSON-escaped; a name is caught; other text passes."""
    probe = "A line of forty characters or more that is not on the list at all."
    assert carriers(["x.md"], lambda _n: probe.encode()) == []
    assert carriers(["backend/qwen_pe_system_prompt_t2i.txt"], lambda _n: b"") == ["backend/qwen_pe_system_prompt_t2i.txt (name)"]
    # a fake list entry stands in for one official line, so the official text is never needed here
    fake = "Stand-in official line used only by this detector test, long enough."
    listed = set(LINE_HASHES.read_text(encoding="utf-8").split()) | {_sha(fake.encode())}
    assert carriers(["a.md"], lambda _n: f"intro\n  {fake}\n".encode(), listed) == ["a.md (line)"]
    golden = json.dumps({"prompt": {"501": {"inputs": {"value": "head\n" + fake + "\ntail"}}}}).encode()
    assert carriers(["g.json"], lambda _n: golden, listed) == ["g.json (line)"]
    assert carriers(["g.json"], lambda _n: golden) == []
