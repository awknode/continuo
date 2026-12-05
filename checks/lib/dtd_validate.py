"""Validate an XML file against a DTD with the Python standard library only.

Used by ``checks/fcpxml-dtd.cjs`` to run Apple's FCPXML 1.9 DTD over the real
exporter's output in the gate.  lxml (libxml2) is not in the Hermes venv and
installs are not allowed, so this implements the part of XML 1.0 validity that a
DTD like FCPXML's uses (XML 1.0 section 3, "Logical structures"):

- parameter entities (``<!ENTITY % name "...">`` / ``%name;``), expanded recursively;
- ``<!ELEMENT>`` content models: ``EMPTY``, ``ANY``, mixed ``(#PCDATA | a | b)*`` and
  element content with ``,`` ``|`` ``?`` ``*`` ``+`` groups (compiled to a regular
  expression over the child element names);
- ``<!ATTLIST>``: undeclared attributes, ``#REQUIRED``, ``#FIXED``, enumerations,
  ``ID`` uniqueness, ``IDREF``/``IDREFS`` resolution, ``NMTOKEN(S)``;
- undeclared elements and a root that differs from the DOCTYPE name.

Not implemented (FCPXML does not use them): general entities beyond the XML
built-ins, NOTATION, conditional sections, external parameter entities.  The
self-tests in ``fcpxml-dtd.cjs`` and an lxml comparison (RESOLVE-PROOF.md) pin
the behaviour.

Usage: ``python dtd_validate.py <dtd> <xml> [<xml> ...]`` prints one JSON object
per file ``{"file", "errors": [...]}``; exit 0 when every file is valid.
"""
from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path

_COMMENT = re.compile(r"<!--.*?-->", re.S)
_PE_DECL = re.compile(r"<!ENTITY\s+%\s+([\w.-]+)\s+(\"[^\"]*\"|'[^']*')\s*>", re.S)
_PE_REF = re.compile(r"%([\w.-]+);")
_DECL = re.compile(r"<!(ELEMENT|ATTLIST)\s+([\w.:-]+)\s+(.*?)>", re.S)
_NAME = r"[\w.:-]+"
_ATT = re.compile(
    rf"\s*({_NAME})\s+(CDATA|IDREFS|IDREF|ID|NMTOKENS|NMTOKEN|ENTITY|ENTITIES|\([^)]*\))\s+"
    r"(#REQUIRED|#IMPLIED|#FIXED\s+(?:\"[^\"]*\"|'[^']*')|\"[^\"]*\"|'[^']*')",
    re.S,
)
_NMTOKEN = re.compile(r"^[\w.:-]+$")


@dataclass
class Attr:
    kind: str
    default: str
    values: tuple[str, ...] = ()
    fixed: str | None = None


@dataclass
class Dtd:
    elements: dict[str, re.Pattern | str] = field(default_factory=dict)  # name -> regex | "EMPTY" | "ANY"
    mixed: dict[str, bool] = field(default_factory=dict)
    attrs: dict[str, dict[str, Attr]] = field(default_factory=dict)


def _expand(text: str, entities: dict[str, str]) -> str:
    for _ in range(50):
        new = _PE_REF.sub(lambda m: entities.get(m.group(1), m.group(0)), text)
        if new == text:
            return new
        text = new
    raise ValueError("parameter entities nest too deep")


def _model_regex(model: str) -> tuple[re.Pattern | str, bool]:
    """Content model -> (compiled regex over ``<name>`` tokens, mixed?) or ``EMPTY``/``ANY``."""
    model = " ".join(model.split())
    if model in ("EMPTY", "ANY"):
        return model, model == "ANY"
    if "#PCDATA" in model:
        names = re.findall(_NAME, model.replace("#PCDATA", ""))
        alternatives = "|".join("(?:" + re.escape(f"<{n}>") + ")" for n in names)
        return re.compile(f"(?:{alternatives})*" if names else ""), True
    out, i = [], 0
    while i < len(model):
        ch = model[i]
        if ch in " ":
            i += 1
        elif ch == "(":
            out.append("(?:")
            i += 1
        elif ch == ")":
            out.append(")")
            i += 1
        elif ch in "?*+|":
            out.append(ch)
            i += 1
        elif ch == ",":
            i += 1
        else:
            match = re.compile(_NAME).match(model, i)
            if match is None:
                raise ValueError(f"cannot read content model near {model[i:i + 20]!r}")
            out.append("(?:" + re.escape(f"<{match.group(0)}>") + ")")  # one atom, so ? * + bind to the whole name
            i = match.end()
    return re.compile("".join(out)), False


def parse_dtd(text: str) -> Dtd:
    text = _COMMENT.sub("", text)
    entities: dict[str, str] = {}
    for name, value in _PE_DECL.findall(text):
        entities.setdefault(name, value[1:-1])  # the first declaration wins (XML 1.0 4.2)
    text = _PE_DECL.sub("", text)
    text = _expand(text, entities)
    dtd = Dtd()
    for kind, name, body in _DECL.findall(text):
        if kind == "ELEMENT":
            dtd.elements[name], dtd.mixed[name] = _model_regex(body)
            continue
        table = dtd.attrs.setdefault(name, {})
        rest = body
        while rest.strip():
            match = _ATT.match(rest)
            if match is None:
                raise ValueError(f"cannot read ATTLIST {name} near {rest.strip()[:40]!r}")
            att, typ, default = match.groups()
            values: tuple[str, ...] = ()
            if typ.startswith("("):
                values = tuple(v.strip() for v in typ[1:-1].split("|"))
                typ = "ENUM"
            fixed = None
            if default.startswith("#FIXED"):
                fixed = default.split(None, 1)[1][1:-1]
                default = "#FIXED"
            table.setdefault(att, Attr(typ, default, values, fixed))  # first declaration binds (XML 1.0 3.3)
            rest = rest[match.end():]
    return dtd


def validate(dtd: Dtd, xml_path: Path, *, root_name: str | None = None) -> list[str]:
    errors: list[str] = []
    try:
        tree = ET.parse(xml_path)
    except (ET.ParseError, OSError) as exc:
        return [f"parse: {exc}"]
    root = tree.getroot()
    raw = Path(xml_path).read_text(encoding="utf-8", errors="replace")
    doctype = re.search(r"<!DOCTYPE\s+([\w.:-]+)", raw)
    expected_root = root_name or (doctype.group(1) if doctype else None)
    if expected_root and root.tag != expected_root:
        errors.append(f"root <{root.tag}> is not the DOCTYPE <{expected_root}>")
    ids: dict[str, str] = {}
    refs: list[tuple[str, str]] = []
    path_of: dict[int, str] = {}

    def walk(node: ET.Element, where: str) -> None:
        path_of[id(node)] = where
        model = dtd.elements.get(node.tag)
        if model is None:
            errors.append(f"{where}: element <{node.tag}> is not declared")
        else:
            children = "".join(f"<{child.tag}>" for child in node)
            text_parts = [node.text or ""] + [child.tail or "" for child in node]
            has_text = any(part.strip() for part in text_parts)
            if model == "EMPTY":
                if len(node) or has_text:
                    errors.append(f"{where}: <{node.tag}> must be empty")
            elif model != "ANY":
                if has_text and not dtd.mixed.get(node.tag):
                    errors.append(f"{where}: <{node.tag}> may not contain text")
                if not model.fullmatch(children):
                    errors.append(f"{where}: children of <{node.tag}> [{children.replace('><', ' ').strip('<>')}] do not match its content model")
        declared = dtd.attrs.get(node.tag, {})
        for att, value in node.attrib.items():
            spec = declared.get(att)
            if spec is None:
                errors.append(f"{where}: attribute {att} of <{node.tag}> is not declared")
                continue
            if spec.kind == "ENUM" and value not in spec.values:
                errors.append(f"{where}: {att}=\"{value}\" of <{node.tag}> is not one of {list(spec.values)}")
            if spec.fixed is not None and value != spec.fixed:
                errors.append(f"{where}: {att} of <{node.tag}> is fixed to \"{spec.fixed}\", not \"{value}\"")
            if spec.kind == "ID":
                if value in ids:
                    errors.append(f"{where}: ID \"{value}\" is used twice")
                ids[value] = where
            elif spec.kind in ("IDREF", "IDREFS"):
                for token in value.split() if spec.kind == "IDREFS" else [value]:
                    refs.append((token, f"{where}: {att}"))
            elif spec.kind in ("NMTOKEN", "NMTOKENS"):
                for token in value.split() if spec.kind == "NMTOKENS" else [value]:
                    if not _NMTOKEN.match(token):
                        errors.append(f"{where}: {att}=\"{value}\" is not an {spec.kind}")
        for att, spec in declared.items():
            if spec.default == "#REQUIRED" and att not in node.attrib:
                errors.append(f"{where}: required attribute {att} of <{node.tag}> is missing")
        counts: dict[str, int] = {}
        for child in node:
            counts[child.tag] = counts.get(child.tag, 0) + 1
            walk(child, f"{where}/{child.tag}[{counts[child.tag]}]")

    walk(root, f"/{root.tag}")
    for token, where in refs:
        if token not in ids:
            errors.append(f"{where} refers to ID \"{token}\", which does not exist")
    return errors


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print(__doc__.strip().splitlines()[-2], file=sys.stderr)
        return 2
    dtd = parse_dtd(Path(argv[1]).read_text(encoding="utf-8"))
    bad = 0
    for name in argv[2:]:
        errors = validate(dtd, Path(name))
        bad += bool(errors)
        print(json.dumps({"file": name, "errors": errors}, ensure_ascii=False))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
