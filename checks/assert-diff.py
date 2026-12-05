"""What a lane loosened, before the owner merges it (lane w8-gate, item 5).

    python checks/assert-diff.py <base> <head> [--repo DIR]

Lists, per file, every change in tests/backend/** and checks/** between two commits that can weaken a check:
  removed    a removed PL.step( / assert / self.assert* / expect( line (one that is not re-added unchanged
             elsewhere in the same file: a moved line is not a removal; a changed line shows old -> new);
  loosened   a numeric literal increased in a tolerance-looking line (<=, <, >=, abs(, Math.abs(, tol, timeout,
             waitForTimeout(, max, delta, places), old and new line paired by position in the hunk;
  added      an added skip / xfail / expectedFailure / .only( / if (false) / pytest.mark.skip, or a `return` as the
             first statement of a test function;
  deleted    a deleted test file, or a test function (def test_* / check('...') / PL.step-less section) that
             disappeared from a file that still exists.
One line per finding: `<file>:<line> <kind>: <old> -> <new>`; exit 0 always (it informs, the owner judges).
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from collections import Counter

SCOPES = ("tests/backend/", "checks/")
CHECK_LINE = re.compile(r"PL\.step\(|\bassert\b|self\.assert\w*\(|\bexpect\(|assert\.\w+\(")
TOL = re.compile(r"<=|<(?!-)|>=|\babs\(|Math\.abs\(|\btol|timeout|waitForTimeout\(|\bmax|delta|places", re.I)
NUM = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?(?:e[-+]?\d+)?)(?![\w.])", re.I)
WEAKEN = re.compile(r"\bskip\b|\bskipif\b|\bxfail\b|expectedFailure|\.only\(|if\s*\(\s*false\s*\)|pytest\.mark\.skip|\.skip\(")
PY_TEST_DEF = re.compile(r"^\s*(?:async\s+)?def\s+(test_\w+)\s*\(")
JS_TEST = re.compile(r"""\b(?:check|test|it)\(\s*(['"`])((?:(?!\1).)+)\1""")


def git(repo: str, *args: str) -> str:
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", check=True).stdout


def is_comment(text: str) -> bool:
    t = text.strip()
    return t.startswith(("#", "//", "*", "/*"))


def nums(text: str) -> list[float]:
    return [float(n) for n in NUM.findall(text)]


def test_names(text: str) -> set[str]:
    names = set()
    for line in text.splitlines():
        m = PY_TEST_DEF.match(line)
        if m:
            names.add(m.group(1))
        for jm in JS_TEST.finditer(line):
            names.add(jm.group(2))
    return names


def parse_hunks(diff: str):
    """Yield (file, status, hunks) with hunks = [(old_start, new_start, [(tag, text)])]."""
    file, status, hunks, cur = None, "M", [], None
    for line in diff.splitlines():
        if line.startswith("diff --git "):
            if file:
                yield file, status, hunks
            file, status, hunks, cur = line.split(" b/", 1)[1], "M", [], None
        elif line.startswith("deleted file mode"):
            status = "D"
        elif line.startswith("new file mode"):
            status = "A"
        elif line.startswith("@@"):
            m = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@", line)
            cur = (int(m.group(1)), int(m.group(2)), [])
            hunks.append(cur)
        elif cur is not None and line[:1] in ("+", "-", " ") and not line.startswith(("+++", "---")):
            cur[2].append((line[0], line[1:]))
    if file:
        yield file, status, hunks


def findings(repo: str, base: str, head: str) -> list[str]:
    out: list[str] = []
    diff = git(repo, "diff", "-U0", "--no-color", "--no-renames", f"{base}..{head}", "--", *SCOPES)
    for file, status, hunks in parse_hunks(diff):
        if status == "D":
            out.append(f"{file}:1 deleted: test file deleted ({len(test_names(git(repo, 'show', f'{base}:{file}')))} tests) -> (none)")
            continue
        removed_all = Counter(t.strip() for _, _, lines in hunks for tag, t in lines if tag == "-")
        added_all = Counter(t.strip() for _, _, lines in hunks for tag, t in lines if tag == "+")
        # Added lines by shape (numbers stripped): a removed check line whose shape is re-added elsewhere in the
        # file was moved or edited, not removed; its numbers are then compared like an in-place edit.
        shapes: dict[str, list[str]] = {}
        for _, _, lines in hunks:
            for tag, t in lines:
                if tag == "+" and not is_comment(t):
                    shapes.setdefault(NUM.sub("#", t.strip()), []).append(t)
        for old_start, new_start, lines in hunks:
            minus = [t for tag, t in lines if tag == "-"]
            plus = [t for tag, t in lines if tag == "+"]
            # Pair old and new lines by position inside the hunk (a modified line is one '-' and one '+').
            for k, old in enumerate(minus):
                new = plus[k] if k < len(plus) else None
                lineno = old_start + k
                stripped = old.strip()
                if is_comment(old) or not stripped:
                    continue
                moved = shapes.get(NUM.sub("#", stripped))
                if (new is None or NUM.sub("#", new.strip()) != NUM.sub("#", stripped)) and moved:
                    new = moved.pop(0)
                if CHECK_LINE.search(old) and added_all[stripped] < removed_all[stripped]:
                    if new is None or not CHECK_LINE.search(new):
                        out.append(f"{file}:{lineno} removed: {stripped[:160]} -> {(new or '(none)').strip()[:160]}")
                    elif new.strip() != stripped and len(CHECK_LINE.findall(new)) < len(CHECK_LINE.findall(old)):
                        out.append(f"{file}:{lineno} removed: {stripped[:160]} -> {new.strip()[:160]}")
                if new is not None and TOL.search(old) and TOL.search(new):
                    a, b = nums(old), nums(new)
                    if len(a) == len(b) and any(y > x for x, y in zip(a, b)):
                        out.append(f"{file}:{lineno} loosened: {stripped[:160]} -> {new.strip()[:160]}")
            for k, new in enumerate(plus):
                if is_comment(new):
                    continue
                if WEAKEN.search(new) and not any(WEAKEN.search(o) for o in minus):
                    out.append(f"{file}:{new_start + k} added: (none) -> {new.strip()[:160]}")
        if status == "A":
            continue
        old_text, new_text = git(repo, "show", f"{base}:{file}"), git(repo, "show", f"{head}:{file}")
        for name in sorted(test_names(old_text) - test_names(new_text)):
            out.append(f"{file}:1 deleted: test {name} -> (none)")
        # `return` as the first statement of a test function, new in head.
        had = {name for name, _ in early_returns(old_text)}
        out += [f"{file}:{n} added: (none) -> return first in {name}" for name, n in early_returns(new_text) if name not in had]
    return out


def early_returns(text: str) -> list[tuple[str, int]]:
    """Python test functions whose first statement (after blanks, comments and the docstring) is `return`."""
    found, lines = [], text.splitlines()
    for i, line in enumerate(lines):
        m = PY_TEST_DEF.match(line)
        if not m:
            continue
        j = i
        while j < len(lines) and not lines[j].split("#")[0].rstrip().endswith(":"):
            j += 1  # a signature over several lines ends at its colon
        j += 1
        while j < len(lines):
            t = lines[j].strip()
            if not t or t.startswith("#"):
                j += 1
                continue
            q = t[:3]
            if q in ('"""', "'''"):
                if t.count(q) >= 2 and len(t) > 3:
                    j += 1
                    continue
                j += 1
                while j < len(lines) and q not in lines[j]:
                    j += 1
                j += 1
                continue
            break
        if j < len(lines) and re.match(r"\s*return\b", lines[j]):
            found.append((m.group(1), j + 1))
    return found


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("base")
    ap.add_argument("head")
    ap.add_argument("--repo", default=".")
    a = ap.parse_args(argv)
    try:
        lines = findings(a.repo, a.base, a.head)
    except subprocess.CalledProcessError as e:
        print(f"assert-diff: git failed: {e.stderr.strip()}", file=sys.stderr)
        return 0
    for line in lines:
        print(line)
    print(f"assert-diff {a.base}..{a.head}: {len(lines)} finding(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
