"""Export the cut-mixed fixture with the real exporter and validate the FCPXML against a DTD.

``python fcpxml_dtd_proof.py <dtd> <work_dir> <ffmpeg>`` prints one JSON object:
``{"fcpxml": path, "errors": [...], "legacy_errors": [...], "self_test": {...}}``.

- ``errors``: Apple's DTD over the FCPXML the exporter writes today (must be []).
- ``legacy_errors``: the same file rewritten the pre-1.9 way (``src`` on ``<asset>``,
  no ``<media-rep>``), which must be rejected; proves the DTD run is not vacuous.
- ``self_test``: the validator against small DTDs with one fault each.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(HERE))

import dtd_validate  # noqa: E402

SELF_DTD = """<!ENTITY % item "a | b">
<!ELEMENT root (head, (%item;)*, tail?)>
<!ATTLIST root version CDATA #FIXED "1">
<!ELEMENT head EMPTY>
<!ATTLIST head id ID #REQUIRED kind (x | y) "x">
<!ELEMENT a (#PCDATA | b)*>
<!ELEMENT b EMPTY>
<!ATTLIST b ref IDREF #IMPLIED>
<!ELEMENT tail EMPTY>
"""
SELF_CASES = {
    "valid": ('<root version="1"><head id="h"/><a>t<b/></a><b ref="h"/><tail/></root>', None),
    "order": ('<root version="1"><a/><head id="h"/></root>', "content model"),
    "missing_required": ('<root version="1"><head/></root>', "required attribute id"),
    "undeclared_attr": ('<root version="1"><head id="h" src="x"/></root>', "attribute src of <head> is not declared"),
    "enum": ('<root version="1"><head id="h" kind="z"/></root>', "is not one of"),
    "fixed": ('<root version="2"><head id="h"/></root>', "is fixed to"),
    "dangling_idref": ('<root version="1"><head id="h"/><b ref="nope"/></root>', "does not exist"),
    "empty_with_child": ('<root version="1"><head id="h"><b/></head></root>', "must be empty"),
    "undeclared_element": ('<root version="1"><head id="h"/><zzz/></root>', "is not declared"),
    "two_tails": ('<root version="1"><head id="h"/><tail/><tail/></root>', "content model"),
}


def self_test(work: Path) -> dict[str, object]:
    dtd = dtd_validate.parse_dtd(SELF_DTD)
    out: dict[str, object] = {}
    for name, (xml, expected) in SELF_CASES.items():
        path = work / f"self-{name}.xml"
        path.write_text('<?xml version="1.0"?>\n<!DOCTYPE root>\n' + xml, encoding="utf-8")
        errors = dtd_validate.validate(dtd, path)
        out[name] = (errors == []) if expected is None else any(expected in e for e in errors)
    return out


def main() -> int:
    dtd_path, work, ffmpeg = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    work.mkdir(parents=True, exist_ok=True)
    ffprobe = ffmpeg.with_name("ffprobe.exe" if ffmpeg.suffix.lower() == ".exe" else "ffprobe")
    from tests.backend.fixtures.timeline_export import support

    pkg = support.load_package()
    sources = support.make_sources(ffmpeg, work / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    plan = pkg.build_plan(support.fixture_document(music_sha=music_sha), support.resolver_for(pkg, sources, music_sha, ffprobe))
    result = support.submodule("export_package").export_package(plan, work / "exports", "fcpxml", ffmpeg=ffmpeg, ffprobe=ffprobe)
    fcpxml = next(result.folder.glob("*.fcpxml"))
    dtd = dtd_validate.parse_dtd(dtd_path.read_text(encoding="utf-8"))
    errors = dtd_validate.validate(dtd, fcpxml)
    legacy_text = re.sub(r'<asset ([^>]*)>\s*<media-rep kind="original-media" src="([^"]+)"/>\s*</asset>', r'<asset \1 src="\2"/>',
                         fcpxml.read_text(encoding="utf-8"))
    legacy = work / "legacy-src-on-asset.fcpxml"
    legacy.write_text(legacy_text, encoding="utf-8")
    print(json.dumps({
        "fcpxml": str(fcpxml),
        "assets": fcpxml.read_text(encoding="utf-8").count("<asset "),
        "media_reps": fcpxml.read_text(encoding="utf-8").count("<media-rep "),
        "verification_dtd_valid": result.manifest["verification"].get("dtd_valid"),
        "errors": errors,
        "legacy_errors": dtd_validate.validate(dtd, legacy),
        "self_test": self_test(work),
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())
