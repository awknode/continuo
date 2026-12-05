# OpenDraft PDF golden files (test fixtures only)

Copied unchanged from OpenDraft (MIT, Copyright (c) 2026 Proteus Technologies, licence in
`LICENSE-opendraft`), `frontend/src/utils/__snapshots__/exportGolden/*.pdf.txt`, the same
commit as `../../opendraft-golden/PROVENANCE.md`. Each file is the jsPDF call log of
OpenDraft's PDF export of the screenplay of the same name in `../../opendraft-golden/`:
`addPage` marks a page break, `text("...", x, y)` a printed line. `tests/backend/test_script_pages.py`
reads where OpenDraft turns its pages and compares that with our pagination (pages.py) run
with OpenDraft's page metrics (A4, 58 lines, its column widths). No code is taken from OpenDraft.
