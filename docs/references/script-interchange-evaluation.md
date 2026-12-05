# Script interchange: why the Fountain/FDX reader is our own

Candidate: `wildwinter/screenplay-tools` Python (MIT, commit e3659406, 2026-10-20). Run for real
on 2026-10-21 against its own tests (28 passed) and on OpenDraft's export golden files
(`tests/backend/fixtures/script/opendraft-golden/`, the same screenplay written by another
program as Fountain and FDX).

| Feature | screenplay-tools Fountain | screenplay-tools FDX | ours (`dashboard/script`) |
|---|---|---|---|
| Scenes, action, dialogue, parenthetical, transition | yes | yes | yes |
| Scene numbers `#2A#` / FDX `Number` | Fountain yes; **FDX read and write drop them** (9/9 lost on feature.fdx) | lost | kept both ways, locked like FDX |
| OMITTED | read as a plain heading | read as a plain heading `OMITTED` | omitted scene, keeps its number, exported as `OMITTED` heading / `.OMITTED #n#` |
| Dual dialogue | Fountain `^` yes | **`<DualDialogue>` dropped entirely** (dual-dialogue.fdx: 1 of 3 speeches left) | both ways |
| Character names and extensions | yes (`.name`, `.extension`) | yes | yes (derived speaker strips extensions) |
| Revision runs `<Text RevisionID>` | — | only the first run kept: "Nobody answers it." lost (revisions.fdx) | all runs joined (marks counted as dropped) |
| Title page | read; FDX writer drops it | not read | read and written (FDX: centred paragraphs) |
| Sections `#`, synopsis `=` | read as elements | not written | top-level `#` = act break, `=` = synopsis, `##` reported as dropped |
| FDX `New Act` / `End of Act` | — | read as action | act break / dropped + counted |
| FDX `SceneProperties` | — | not read | Title + Summary = synopsis, written back |
| Notes `[[ ]]` | kept as text with blank lines appended to the action | not written | reserved for our scene ids; other notes stay in scene text |
| Boneyard | element | not written | aside scenes |
| Unsafe XML | `ET.fromstring` on any input (no DOCTYPE guard) | | DOCTYPE/ENTITY refused, 8 MiB cap |

Decision: **not vendored**. Its FDX side loses exactly what this document needs most (locked
numbers: 0 of 9 written back for feature.fdx; OMITTED; dual dialogue; revision runs) and its element model has no place for scene
ids, aside or act breaks, so we would wrap and patch most of it. The reader/writer here is
~600 lines in `fountain.py` + `fdx.py`, tested on the same golden files in both formats
(`tests/backend/test_script_interchange.py`). No code from screenplay-tools or OpenDraft is
copied; the OpenDraft golden files are test fixtures under their MIT licence.

Known limits (reported, not silently changed):
- OpenDraft writes a multicam act as forced action `!ACT ONE`; Fountain readers (ours too)
  read that as action, so it becomes a heading-less first scene, not an act break. The FDX of
  the same script has `New Act` and imports as an act break.
- FDX `Sound Effect` / `Music Cue` / `General` / `Shot` import as action (counted in
  `dropped.types`); script notes, revision colours, page layout and fonts are not kept.
- FDX export has no aside scenes (counted in `not_exported.aside_not_exported`) and no
  card positions (they only live in script.json).
- PDF is not part of this evaluation.
