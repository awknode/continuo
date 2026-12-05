"""w41-qwen2: stand-in system prompts for the Qwen-Image catalog enhancer tests.

Continuo ships neither of Qwen's official PE system prompts (they are model files on the artist's machine). Tests
write these short texts themselves and inject their sha256 into the adapter's pin, so the "text present" path is
exercised without the official text anywhere in the repository.
"""
from __future__ import annotations

import hashlib

STAND_IN = {
    "t2i": "Stand-in t2i system prompt written by the test (not Qwen's text).",
    "edit": "Stand-in edit system prompt written by the test (not Qwen's text).",
}
# The pins the adapter ships: sha256 of Qwen's official texts, stripped of outer whitespace.
OFFICIAL_SHA256 = {
    "t2i": "7950572bdd4c8350b6bddd38c7af74c517d77799c8b9e2572aa6bbd5e9e7de73",
    "edit": "f2676789fdfcc427f9f314df0d01d3f3f2526b79aaa026274b3f493387a7940b",
}


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def pin_stand_ins(module) -> None:
    """Point a freshly loaded adapter module's pin at the stand-in texts (that module instance only)."""
    module.SYSTEM_PROMPT_SHA256 = {task: sha256(text) for task, text in STAND_IN.items()}


def stand_in_bytes(task: str, *, crlf: bool = False, trailing_newline: bool = True) -> bytes:
    text = STAND_IN[task] + ("\n" if trailing_newline else "")
    return (text.replace("\n", "\r\n") if crlf else text).encode("utf-8")
