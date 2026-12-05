#!/usr/bin/env python3
"""Write ROADMAP.md for the public repo from the project plan (w23-first, BCK-205 prep).

Reads the plan (read-only): every register row whose roadmap class is a must, sorted into
    Now    works and is proven            (status erfuellt)
    Next   built, being proven / finished (status halb, ungeprueft)
    Later  planned                        (status offen, fehlt, verletzt, neu)
grouped by the plan's tracks (roadmap_meta.spuren, English names). The text of a row is its English line (was_en),
else the English reason of its roadmap entry. Nothing internal is published: no row ids, no German, no paths, no
private names; a row whose text still holds one of those is left out and counted at the end (honest totals).

Usage: python scripts/build-roadmap.py [--plan PLAN.json] [--out ROADMAP.md]
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path

DEFAULT_PLAN = Path(os.environ["FILM_SUITE_PLAN"]) if os.environ.get("FILM_SUITE_PLAN") else None  # no default: --plan
SECTIONS = (
    ("Now", "Release requirements met and proven on a real install. Each line states the requirement, or the problem "
            "it closed.", {"erfuellt"}),
    ("Next", "Built; being proven on a real install or finished.", {"halb", "ungeprueft"}),
    ("Later", "Planned for the release.", {"offen", "fehlt", "verletzt", "neu"}),
)
# Row ids (IMG-001), file paths, German letters and words, owner/lane jargon and private names never reach the page.
_HIDE = re.compile(
    r"\b[A-Z]{2,4}-\d{2,4}\b|[A-Za-z]:[\\/]|[\w.-]+/[\w.-]+\.(?:md|json|py|js|html)\b|[äöüÄÖÜß]"
    r"|\b(?:Owner|owner|lane|Lane|wave|bench|charta|Tafel|board|Install \d+|"
    r"und|nicht|oder|der|die|das|mit|ist|Codex|P0|Use case \d+|pm repair|rule \d+|rules \d)\b|\bF\d{1,2}\b|\(F\d|AUD-|CUT-",
)
# Plain words for the reader of a public repo (the plan speaks of the hackathon's judges).
_WORDS = ((re.compile(r"\ba judge\b"), "a new user"), (re.compile(r"\bA judge\b"), "A new user"),
          (re.compile(r"\bjudges\b"), "new users"), (re.compile(r"\bjudge's\b"), "new user's"))
_TRAIL = re.compile(r"\s*[;:,]\s*$")


def _text(row: dict) -> str:
    text = row.get("was_en") or (row.get("roadmap") or {}).get("grund") or ""
    for rx, word in _WORDS:
        text = rx.sub(word, str(text))
    text = re.sub(r"\b(DESIGN\.md|run-gate)\b(?! \(internal\))", r"\1 (internal)", str(text))
    return _TRAIL.sub("", " ".join(str(text).split())).rstrip(".") + "."


def roadmap(plan: dict) -> str:
    tracks = {s["id"]: s["name"] for s in (plan.get("roadmap_meta") or {}).get("spuren") or []}
    order = list(tracks)
    musts = [r for r in plan.get("register") or [] if isinstance(r.get("roadmap"), dict) and r["roadmap"].get("klasse") == "muss"]
    lines = ["# Roadmap", "",
             "What Continuo does today, what is being finished, and what is planned. Generated from the project plan "
             "(the release musts only); every line is a user-visible capability or rule.", ""]
    hidden = 0
    for title, blurb, states in SECTIONS:
        rows = [r for r in musts if r.get("status") in states]
        shown: dict[str, list[str]] = {}
        for r in rows:
            text = _text(r)
            if len(text) < 12 or _HIDE.search(text):
                hidden += 1
                continue
            shown.setdefault(r["roadmap"].get("spur") or "", []).append(text)
        lines += [f"## {title}", "", blurb, ""]
        if not shown:
            lines += ["Nothing listed yet.", ""]
        for track in sorted(shown, key=lambda t: (order.index(t) if t in order else len(order), t)):
            lines += [f"### {tracks.get(track, 'Other')}", ""]
            lines += [f"- {t}" for t in sorted(set(shown[track]))]
            lines.append("")
    total = len(musts)
    lines += ["---", "", f"{total} release musts in the plan; {hidden} of them are internal working notes and are not listed here.", ""]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--plan", type=Path, default=DEFAULT_PLAN, required=DEFAULT_PLAN is None)
    parser.add_argument("--out", type=Path, default=Path("ROADMAP.md"))
    args = parser.parse_args(argv)
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    args.out.write_text(roadmap(plan), encoding="utf-8", newline="\n")
    print(args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
