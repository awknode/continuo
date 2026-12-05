"""Privacy guard for the public source tree.

    python checks/privacy-guard.py            # scan the tracked files of this repository
    python checks/privacy-guard.py --root DIR # scan every file under DIR (a built catalog tree)

Fails (exit 1, one line per finding) on:
  - a machine path: a Windows or POSIX home folder of any user but the neutral ``artist``, or the Hermes cache
    folder below AppData;
  - a work-package id in a file name (``w12-``, ``w12_`` at the start of a path segment);
  - something that looks like a token or a private key;
  - text chunks in a PNG (tEXt, zTXt, iTXt, eXIf) and EXIF or XMP in a JPEG (cameras and editors write
    names, places and software there);
  - in comment text (Python ``#`` and docstrings, JavaScript ``//`` and ``/* */``, shell and YAML ``#``, the
    bundle's own comments), in the note-like string values of shipped JSON and in shipped skill Markdown:
    ``dated-mention`` (a day.month or day-month-year date), ``role-date`` (a role word next to such a date),
    ``attributed-quote`` (a remark in quotes attributed to a person), ``german-quote`` (German quoted wording)
    and ``private-pointer`` (a pointer at private working notes). A comment gives the reason for the code, never who
    said what or when or where it was noted. Work ids, quoted UI strings, version numbers, licence and commit
    provenance stay allowed.
Private words, real file names and the maintainer's folder names are not listed here: they are the private guard's job (kept outside the
repository, hashed). Planted fake secrets of the redaction tests are allowed by exact file and line.
"""
from __future__ import annotations

import argparse
import re
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NEUTRAL_USER = "artist"

TEXT_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("machine-path", re.compile(r"\b[A-Za-z]:(?:\\\\|\\|/)+Users(?:\\\\|\\|/)+(?!" + NEUTRAL_USER + r"\b)(?!<)[A-Za-z0-9._-]+",
                                re.IGNORECASE)),
    ("machine-path", re.compile(r"(?<![\w.~:\\/-])/(?:home|Users)/(?!" + NEUTRAL_USER + r"\b)(?!<)[A-Za-z0-9._-]+")),
    ("machine-path", re.compile(r"\bAppData(?:\\\\|\\|/)+Local(?:\\\\|\\|/)+hermes(?:\\\\|\\|/)+cache\b", re.IGNORECASE)),
    ("token", re.compile(r"\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9_-]{20,}|\bxox[abp]-[A-Za-z0-9-]{10,}"
                         r"|\bAKIA[0-9A-Z]{16}\b|\bhf_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----")),
)
LANE_FILE = re.compile(r"(?:^|/)w[0-9]{2}[-_]")
# Fake secrets the redaction tests plant on purpose (file, rule).
ALLOWED = {
    ("tests/backend/test_w39_env_real_child.py", "token"),
    ("tests/backend/test_w39_env_child_env.py", "token"),
    ("tests/backend/test_contract.py", "token"),
    ("checks/privacy-guard.py", "token"),
    ("tests/backend/test_privacy_guard.py", "token"),
    ("tests/backend/test_privacy_guard.py", "machine-path"),
    ("tests/backend/test_w23_first_publish.py", "machine-path"),  # the refused examples
    ("scripts/build-catalog.py", "machine-path"),  # its refused marker
}
GENERATED = {"desktop/film-suite/plugin.js"}  # built from src/: its source files are scanned
# The bundle keeps the comments of its source files, so the comment rules read it too (its package sections are
# third-party text and stay out: the bundle marks each section with a "// <path>" line).
BUNDLES = {"desktop/film-suite/plugin.js", "desktop/plugin.js"}

# --- comment rules -------------------------------------------------------------------------------------------------
_MONTH = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
DATE = re.compile(
    r"(?<![\d.\w])(?:0[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])\.(?:20\d\d)?(?!\d)"  # day.month., two digits each
    r"|(?<![\w.])[0-3]?\d " + _MONTH + r"\b(?: 20\d\d)?"  # day, month name, optional year
    r"|\b" + _MONTH + r" [0-3]?\d\b(?:, 20\d\d)?(?![\d:.])"  # month name, day
    r"|\b20\d\d-[01]\d-[0-3]\d\b")  # ISO year-month-day
ROLE = re.compile(r"\b(?:artist|owner|maintainer|tester|reviewer|orchestrator|user)(?:'s)?\b|\b(?:his|her)\b",
                  re.IGNORECASE)
# Third-party provenance on the same line keeps a date: a commit id (hex with a letter and a digit), a released
# version, or a recorded prompt text's "until <date>" version key.
# A cited outside source keeps its date too (a skill reference's "[community, <date>]", "Sources (accessed <date>)",
# a link on the line): that is when the source said it, not a working note.
PROVENANCE = re.compile(r"\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b|\breleased\b|\bv\d+\.\d+"
                        r"|\[(?:community|official|paper|vendor|maintainer)\b|\baccessed\b|https?://")
# A skill reference's source tag "[maintainer, <node> author, <date>]" names an outside node's maintainer: the role
# word inside a citation tag is not a person of this project next to a date.
CITATION_ROLE = re.compile(r"\[(?:maintainer|community|official)\b[^\]\n]*\]?")
UNTIL_KEY = re.compile(r"\buntil $")
# The house separator " · " marks a quoted UI string ("Take n · Notes"), not a remark.
UI_STRING = re.compile(r"\S \u00b7 \S")
QUOTE = re.compile(r"[\"\u201c\u201e]([^\"\u201c\u201d\u201e\n]{1,240}?)[\"\u201c\u201d]")
ATTRIBUTED = re.compile(r"\b(?:artist|owner|maintainer|tester|reviewer|orchestrator)(?:'s)?\b[\s\S]{0,60}?"
                        r"\b(?:said|says|wrote|asked|answered|complained|told|put it|called it|words|rules?|review|"
                        r"steer|(?:decision|note)s? \d+)\b", re.IGNORECASE)
# German quoted wording: a German function word, or an umlaut in a quote of three words or more (a name such as
# "Bj\u00f6rn Ottosson" stays; "Klein" alone is the FLUX.2 Klein model, not German).
GERMAN_WORD = re.compile(r"\b(?:und|nicht|ist|ein|eine|der|die|das|mit|nach|ganz|wandert|dar\u00fcber|gesperrt|"
                         r"Freigabe|Etappe|Rahmen|Paradebeispiel|Tafel)\b")
UMLAUT = re.compile(r"[\u00e4\u00f6\u00fc\u00c4\u00d6\u00dc\u00df]")
PRIVATE_POINTER = re.compile(
    r"(?i)(?<![$\w{])(?:cache/)?scratch/[\w./-]+|\bintb/|\bIL/[\w./-]+"
    r"|continuo-build-tree|\bw\d\d-[\w-]+-(?:STUDY|REPORT|COLDREVIEW|HANDWRITING|APPROVAL|BRIEF)\b|codex-planning-arch"
    r"|\bHANDOFF-\w|\bANSWERS-\d|(?-i:(?<![\w-])plan\.json)\b|\blane report\b")
# Shipped data: the string values of these keys are notes a person writes (JSON under the backend and workflows).
NOTE_KEYS = ("note", "notes", "source", "measured", "license_source", "description", "warning", "why")
_NOTE_VALUE = re.compile(r'"(' + "|".join(NOTE_KEYS) + r')"\s*:\s*("(?:[^"\\]|\\.)*")')
COMMENT_ALLOWED = {
    # UI date formats these files produce and check (a month name and a day, as the Media column shows them).
    ("desktop/film-suite/src/media/column/day-label.js", "dated-mention"),
    ("desktop/film-suite/src/media/column/human-when.js", "dated-mention"),
    ("checks/media-day-label.cjs", "dated-mention"),
    ("checks/media-human-when.cjs", "dated-mention"),
    # German screenplay fixtures: their quoted German lines are the test data.
    ("checks/page-live/script-a.cjs", "german-quote"),
    ("checks/page-live/script-c.cjs", "german-quote"),
    ("tests/backend/test_w14_fix_review.py", "german-quote"),
    # The planted cases of the guard's own test.
    ("tests/backend/test_privacy_guard.py", "private-pointer"),
}


def _js_comment_spans(text: str) -> list[tuple[int, int]]:
    """Start and end offsets of every ``//`` and ``/* */`` comment, skipping strings, templates and regex literals."""
    spans: list[tuple[int, int]] = []
    n, i = len(text), 0
    braces: list[int] = []  # open-brace depth of each template expression we are inside
    depth, prev, word = 0, "", ""
    while i < n:
        c = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if c in "\"'":
            i += 1
            while i < n and text[i] != c and text[i] != "\n":
                i += 2 if text[i] == "\\" else 1
            i, prev, word = i + 1, c, ""
            continue
        if c == "`" or (c == "}" and braces and braces[-1] == depth):
            if c == "}":
                braces.pop()
            i += 1
            while i < n and text[i] != "`":
                if text[i] == "\\":
                    i += 2
                    continue
                if text.startswith("${", i):
                    braces.append(depth)
                    i += 2
                    break
                i += 1
            else:
                i += 1
            prev, word = "`", ""
            continue
        if c == "/" and nxt == "/":
            end = text.find("\n", i)
            end = n if end < 0 else end
            spans.append((i, end))
            i = end
            continue
        if c == "/" and nxt == "*":
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            spans.append((i, end))
            i = end
            continue
        if c == "/" and (prev in "" or prev in "(,=:[!&|?{};+-*%<>~^" or word in
                         ("return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw",
                          "yield", "await")):
            i += 1
            klass = False
            while i < n and text[i] != "\n" and (klass or text[i] != "/"):
                if text[i] == "\\":
                    i += 1
                elif text[i] == "[":
                    klass = True
                elif text[i] == "]":
                    klass = False
                i += 1
            i += 1
            prev, word = "/", ""
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        if c.isalnum() or c in "_$":
            word = word + c if prev == "w" else c
            prev = "w"
        elif not c.isspace():
            prev, word = c, ""
        i += 1
    return spans


def _hash_comment_spans(text: str) -> list[tuple[int, int]]:
    """``#`` comments of shell, YAML and TOML: a ``#`` at a line start or after a space, outside quotes."""
    spans, at = [], 0
    for line in text.splitlines(keepends=True):
        quote = ""
        for k, ch in enumerate(line):
            if quote:
                quote = "" if ch == quote else quote
            elif ch in "\"'":
                quote = ch
            elif ch == "#" and (k == 0 or line[k - 1].isspace()):
                spans.append((at + k, at + len(line.rstrip("\r\n"))))
                break
        at += len(line)
    return spans


def _py_parts(text: str) -> tuple[list[tuple[int, str]], str]:
    """(line, text) of every comment and docstring, and the code's other string literals joined (for the quote test)."""
    import ast
    import io
    import tokenize
    parts: list[tuple[int, str]] = []
    strings: list[str] = []
    docs: set[int] = set()
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError):
        tree = None
    if tree is not None:
        for node in ast.walk(tree):
            if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:
                first = node.body[0]
                if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) \
                        and isinstance(first.value.value, str):
                    docs.add(first.lineno)
                    parts.append((first.lineno, first.value.value))
    try:
        for tok in tokenize.generate_tokens(io.StringIO(text).readline):
            if tok.type == tokenize.COMMENT:
                parts.append((tok.start[0], tok.string))
            elif tok.type == tokenize.STRING and tok.start[0] not in docs:
                strings.append(tok.string)
    except (tokenize.TokenError, IndentationError, SyntaxError):
        for start, end in _hash_comment_spans(text):
            parts.append((text.count("\n", 0, start) + 1, text[start:end]))
    return parts, "\n".join(strings)


def _spans_to_parts(text: str, spans: list[tuple[int, int]]) -> list[tuple[int, str]]:
    return [(text.count("\n", 0, a) + 1, text[a:b]) for a, b in spans]


def _bundle_spans(text: str) -> list[tuple[int, int]]:
    """Comments of the bundle's own source sections (the ``// desktop/...`` sections), not of package sections."""
    marks = [(m.start(), m.group(1))
             for m in re.finditer(r"^// ((?:node_modules|desktop)/\S+)\r?$", text, re.MULTILINE)]
    keep = []
    for k, (at, name) in enumerate(marks):
        if name.startswith("desktop/"):
            keep.append((at, marks[k + 1][0] if k + 1 < len(marks) else len(text)))
    return [s for s in _js_comment_spans(text) if any(a <= s[0] < b for a, b in keep)
            and not re.fullmatch(r"// (?:node_modules|desktop)/\S+\r?", text[s[0]:s[1]])]


def _md_entry(text: str):
    """In Markdown a source list entry or a bracketed citation wraps over lines: a date's provenance is read from
    its whole entry (back to the line that opens a list item, a heading or a blank line, on to the next one)."""
    lines = text.split("\n")
    opener = re.compile(r"\s*(?:[-*|#`]|\d+\.)")

    def entry(at: int) -> str:
        start = at - 1
        while start > 0 and lines[start].strip() and not opener.match(lines[start]):
            start -= 1
        end = at
        while end < len(lines) and lines[end].strip() and not opener.match(lines[end]):
            end += 1
        return " ".join(lines[start:end])
    return entry


COMMENT_RULES = ("dated-mention", "role-date", "attributed-quote", "german-quote", "private-pointer")
COMMENT_SUFFIXES = (".py", ".js", ".cjs", ".mjs", ".sh", ".yml", ".yaml", ".toml", ".ps1")


def note_parts(rel: str, text: str) -> tuple[list[tuple[int, str]], str] | None:
    """The text the comment rules read in one file, as (line, text) parts, and the file's other text (UI strings,
    code strings) the quote test compares with. None = the comment rules do not read this file."""
    import json
    if rel in BUNDLES:
        spans = _bundle_spans(text)
    elif rel.endswith(".py"):
        return _py_parts(text)
    elif rel.endswith((".js", ".cjs", ".mjs")):
        spans = _js_comment_spans(text)
    elif rel.endswith(COMMENT_SUFFIXES):
        spans = _hash_comment_spans(text)
    elif rel.endswith(".json") and rel.startswith(("backend/film-suite/", "workflows/", "dashboard/")):
        parts = []
        for m in _NOTE_VALUE.finditer(text):
            try:
                value = json.loads(m.group(2))
            except ValueError:
                continue
            parts.append((text.count("\n", 0, m.start()) + 1, value))
        return parts, _NOTE_VALUE.sub("", text)
    elif rel.endswith(".md") and rel.startswith(("backend/film-suite/skills/", "skills/")):
        return [(k + 1, line) for k, line in enumerate(text.split("\n"))], ""
    else:
        return None
    rest, at = [], 0
    for a, b in spans:
        rest.append(text[at:a])
        at = b
    rest.append(text[at:])
    return _spans_to_parts(text, spans), "".join(rest)


def note_findings(parts: list[tuple[int, str]], shown, cite=None) -> list[tuple[int, str]]:
    """(line, rule) for each part that breaks a comment rule. ``shown(quote)`` says whether a quoted text is also
    a string outside comments (then it is a UI or design string, not a remark). ``cite(line)`` gives the text a
    date's provenance is read from when that is more than its own line (a Markdown source list entry)."""
    found: list[tuple[int, str]] = []
    for line, body in parts:
        for m in DATE.finditer(body):
            row = body[body.rfind("\n", 0, m.start()) + 1:]
            row = row[:row.find("\n")] if "\n" in row else row
            if cite is not None:
                row = cite(line + body.count("\n", 0, m.start())) or row
            near = CITATION_ROLE.sub(" ", body[max(0, m.start() - 40):m.end() + 40])
            at = line + body.count("\n", 0, m.start())
            if ROLE.search(near):
                found.append((at, "role-date"))  # no exception: a person next to a date is never provenance
            elif not (PROVENANCE.search(row) or UNTIL_KEY.search(body[max(0, m.start() - 6):m.start()])):
                found.append((at, "dated-mention"))
        for m in QUOTE.finditer(body):
            quoted = m.group(1).strip()
            at = line + body.count("\n", 0, m.start())
            if GERMAN_WORD.search(quoted) or (UMLAUT.search(quoted) and len(quoted.split()) >= 3):
                found.append((at, "german-quote"))
                continue
            before = body[max(0, m.start() - 140):m.start()]
            hit = list(ATTRIBUTED.finditer(before))
            if hit and len(before) - hit[-1].end() <= 80 and len(quoted.split()) >= 3 and not shown(quoted) \
                    and not UI_STRING.search(quoted):
                found.append((at, "attributed-quote"))
        for m in PRIVATE_POINTER.finditer(body):
            found.append((line + body.count("\n", 0, m.start()), "private-pointer"))
    return sorted(set(found))


def tracked_files(root: Path) -> list[str]:
    out = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], capture_output=True, check=True).stdout
    return [name for name in out.decode("utf-8").split("\0") if name]


def png_text_chunks(data: bytes) -> list[str]:
    found, i = [], 8
    while i + 8 <= len(data):
        length = struct.unpack(">I", data[i:i + 4])[0]
        kind = data[i + 4:i + 8].decode("latin-1")
        if kind in ("tEXt", "zTXt", "iTXt", "eXIf"):
            found.append(kind)
        if kind == "IEND":
            break
        i += 12 + length
    return found


def jpeg_metadata(data: bytes) -> list[str]:
    found, i = [], 2
    while i + 4 <= len(data) and data[i] == 0xFF:
        marker = data[i + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        length = struct.unpack(">H", data[i + 2:i + 4])[0]
        body = data[i + 4:i + 2 + length]
        if marker == 0xE1:
            found.append("EXIF" if body.startswith(b"Exif") else "XMP" if b"ns.adobe.com/xap" in body[:80] else "APP1")
        if marker == 0xDA:
            break
        i += 2 + length
    return found


def scan_file(rel: str, data: bytes, shown=None) -> list[str]:
    findings = []
    if LANE_FILE.search(rel):
        findings.append(f"{rel}: lane-file-name")
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        findings += [f"{rel}: png-{kind}" for kind in png_text_chunks(data)]
        return findings
    if data[:2] == b"\xff\xd8":
        findings += [f"{rel}: jpeg-{kind}" for kind in jpeg_metadata(data)]
        return findings
    if b"\x00" in data[:8000]:
        return findings
    text = data.decode("utf-8", "replace")
    if rel in BUNDLES:
        return findings + comment_findings(rel, text, shown)
    if rel in GENERATED:
        return findings
    for rule, rx in TEXT_RULES:
        if (rel, rule) in ALLOWED:
            continue
        for m in rx.finditer(text):
            findings.append(f"{rel}:{text.count(chr(10), 0, m.start()) + 1}: {rule}")
    return findings + comment_findings(rel, text, shown)


def comment_findings(rel: str, text: str, shown=None) -> list[str]:
    """Comment-rule findings of one file. ``shown`` tells whether a quoted text is also text outside comments
    somewhere in the scanned tree; without it only this file's own non-comment text counts."""
    got = note_parts(rel, text)
    if got is None:
        return []
    parts, rest = got
    cite = _md_entry(text) if rel.endswith(".md") else None
    hits = note_findings(parts, lambda quoted: quoted in rest or bool(shown and shown(quoted)), cite)
    return [f"{rel}:{line}: {rule}" for line, rule in hits if (rel, rule) not in COMMENT_ALLOWED]


def scan(root: Path, names: list[str] | None = None) -> list[str]:
    if names is None:
        names = sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file() and ".git" not in p.parts)
    texts: dict[str, bytes] = {}
    for rel in names:
        path = root / rel
        if path.is_file():
            texts[rel] = path.read_bytes()
    # A quote that is also code, a UI string or a design document's text somewhere in the tree is that string,
    # not a remark: the text outside comments of every scanned file is what a quote is compared with.
    outside: list[str] = []
    for rel, data in texts.items():
        if b"\x00" in data[:8000]:
            continue
        text = data.decode("utf-8", "replace")
        got = None if rel in BUNDLES else note_parts(rel, text)
        outside.append(text if got is None else got[1])
    corpus = "\n".join(outside)
    findings: list[str] = []
    for rel, data in texts.items():
        findings += scan_file(rel, data, lambda quoted: quoted in corpus)
    return findings


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, help="scan every file under this folder instead of the tracked files")
    args = parser.parse_args(argv)
    findings = scan(args.root) if args.root else scan(ROOT, tracked_files(ROOT))
    for line in findings:
        print(line)
    print(f"privacy-guard: {len(findings)} finding(s)")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
