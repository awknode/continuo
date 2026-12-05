---
name: Continuo (Film Suite)
version: 1.0
status: binding. Approved by the maintainer: the History and Hermes-in-the-script layout, draggable panels, the inspector grammar, the Audio page, Audio board 2 and the shared components below. The Time view block is binding for Cut as built and for Audio as approved.
source_of_truth: code. Tokens live in desktop/film-suite/src/shared/ui/styles/workstation.js (FW_TOKENS), blocks in src/shared/ui/components/. This file names them and gives the rules; checks/lib/design-grammar.cjs (measurement), the page-live section DesignGallery and checks/design-ratchet.cjs hold the code to it.
precedence: the maintainer's decision > this file > a page's own design notes > an implementer's own judgement. A conflict is reported, never resolved silently.
tokens:
  colour (roles; every chrome colour resolves to a live Hermes theme variable):
    surface:        --fw-s1   # page, panels           = var(--ui-bg-chrome)
    surface-well:   --fw-s0   # fields, wells           = var(--ui-bg-sidebar)
    surface-raised: --fw-s2   # inspector body          = 4 % base over chrome
    surface-top:    --fw-s3   # menus, secondary button = 9 % base over chrome
    track:          --fw-track      # segmented track, empty tile
    hover:          --fw-hover
    press:          --fw-press
    row-selected:   --fw-row-sel    # selected list row (neutral)
    selected:       --fw-sel-bg + --fw-sel-shadow   # selected segment/tab item (Hermes look A)
    line:           --fw-line        # hairlines between regions
    line-strong:    --fw-line-strong # field borders (alias --fw-line-2)
    text:           --fw-t1   # values, titles
    text-muted:     --fw-t2   # secondary values
    text-label:     --fw-t3   # labels, meta, icons at rest
    accent:         --fw-accent, --fw-on-accent, --fw-accent-ring   # ONE primary action per surface + focus ring
    state:          --fw-ok, --fw-warn, --fw-err   # dots, icons, warning/error text only
    hermes:         --fw-hermes   # Hermes' mark and Hermes' changes
    stage:          --fw-stage    # around a picture: theme lightness, zero chroma
    on dark stage:  --fw-on-scrim # labels on a dark player or dark picture overlay, independent of theme
  type:
    family: var(--font-sans) (Hermes; the theme may change it)
    body:  --fw-fs .75rem (12 px) / --fw-lh 1rem
    meta:  --fw-fs-meta .6875rem (11 px)   # meta only, never a value the user decides on
    title: --fw-fs-title .875rem (14 px)   # object name in a head, primary button
    weight: 400 body, 600 titles and section headers
    numerals: tabular-nums for every value
  size:
    control:       --fw-ctl-h 28px    # field, select, button, segmented control
    control-small: --fw-ctl-h-sm 24px # compact rows, icon buttons in lists, hit target minimum
    bar:           --fw-bar-h 36px    # page bar, panel title/tab row (both side panels), suite bar, transport
    section-head:  30px               # .fw-sec-h
    primary-large: 36px               # .fw-btn-lg, footer primary only
    label-column:  68px + 8px gap     # .fw-prow (the one label column; 76px uses are migration debt)
    list-name-column: longest entry, max 96px
    inspector:     --fw-insp-w default, drag 220-520px; media column 200-480px (FW_PANE_LIMITS)
    space: 4px unit; panel padding 12px; row gap 8px; group gap >= 12px
  radius:
    picture: 0
    control: --fw-r0 2px, --fw-r1 3px, --fw-r2 4px
    track:   --fw-r-track 5px (segmented track only)
    never:   pills, 999px, 50% (except data: colour-wheel faces, pucks, state dots)
---

# Continuo design system

This file is read before any UI work. A new surface is composed from the blocks below; it needs a board only
when it needs a block that is not listed here. A design change is made here and in the token or block it
names, and every surface that uses that block follows.

## 1. Principles (short form)

1. **Hermes is the material.** Chrome colour, type, radius and control come from Hermes theme variables
   through the roles above. A hex value in chrome is a defect. Light, dark and every Hermes theme work.
2. **The work gets the space.** Canvas, player, timeline, sheet: the largest area and the top position.
3. **Pro density, Hermes measure.** One-line rows, 28 px controls, no oversized buttons.
4. **Accent means do or focus.** One accent action per surface and the focus ring. Selection and on-states
   are neutral (look A), never accent.
5. **Quiet.** No status prose, no instructions, no next-step hints, no reason codes. States are values.
   Tooltip (always the Hermes tooltip) = action + shortcut; on a disabled control action · reason in words
   ("Undo · nothing to undo"), never a code. English UI. Banned words: Generating, queued, pane, yet.
6. **Free work first.** Every page works without a script or plan; planning objects appear once they exist.

## 2. Blocks

Each block has one implementation in `src/shared/ui/`. Pages import it; they never restyle it.
"Measured" names what checks/lib/design-grammar.cjs asserts.

### Page skeleton
Left: Media column (draggable, 200-480 px). Centre: the work. Right: inspector (draggable, 220-520 px).
Both side panels carry the same drag grip on every page, and the work starts directly at the Media column's
edge (one 1 px line, no gutter). Below 900 px: inspector below the work, Media as a drawer. Width persists per
page and pane.

### Bar (`.fw-bar`)
36 px. Page name, document name, values. Actions are borderless square icon buttons with tooltip
(action + shortcut); frames only on value fields and selectors, and a selector has a chevron. Groups are
separated by space (>= 12 px), never by boxes. Undo/Redo are icons placed directly after the document name, on
every page (Video and Deliver included). Overflow goes into a More menu; nothing is dropped at 496 px. At most
one primary.
Measured: height 36; 0 framed action buttons; icon buttons square; group gaps >= 12; Undo is the first control
after the document name.

### Inspector
1. **Tab row** (`.fw-dtabs`, 36 px): tabs only for different objects (Settings · History; Clip · Audio ·
   History; Scene · History; Cut · History), never for setting groups. Selected tab = text underline
   (`--fw-tab-line`). Hide-inspector ✕ at the right end (Ctrl+[). A panel without tabs uses the same row
   with its title (`.is-title`); the Media column's head is this row too (36 px, see Shared components).
2. **Head**: object name (14 px, 600) left, one meta value right (track, page count, clip count). No prose.
3. **Section** (`.fw-sec`): header 30 px = icon · title · value · at most one icon action · chevron. The
   value stays visible when collapsed and is right-aligned before the chevron on one common edge. The reset
   icon appears only when something in the section changed. Empty sections start collapsed. No rule under
   the last section.
4. **Row** (`.fw-prow`): label column 68 px + 8 px gap; the control fills the rest. Multi-line content
   top-aligns its label. Read-only values are text on the same left edge as field text; a locked value
   carries a lock glyph, never a greyed field. Long paths wrap, never truncate the distinguishing end.
5. **List in a section** (lines, files, takes, jobs): name column sized to the longest name (max 96 px),
   text up to two lines, cut at a word with an ellipsis.
6. **Footer** (`.fw-insp-f`): pinned. The primary action full width; its result ("Added as Job 3") right
   below it as meta text.
7. **Nothing selected** shows the properties of the container (Cut → cut properties: Format, Timing,
   Markers), never an empty panel and never a sentence.
Measured per inspector state at 496 · 1024 · 1600, light and dark: one label-column edge, one value edge,
one header-value edge, control heights in {24, 28, 30, 36}, tab row 36, nothing overflows horizontally.

### Controls
- **Button** (`.fw-btn`): three tiers only. Primary (`.fw-btn-primary`, accent, one per surface, footer or
  bar). Secondary (`.fw-btn-secondary`, neutral fill). Ghost icon (`.fw-btn-icon`, borderless, square,
  tooltip). Danger only for destructive confirmation. Height 28 (24 in dense lists, 36 for the footer
  primary).
- **Disabled** (`aria-disabled=true`; `:disabled` only where the control need not be reached): the control keeps
  its place, size and tooltip (action · reason, "Fit · No picture open"); its ink drops to 40 % opacity, so a
  disabled control never looks like a resting ghost icon. It stays reachable by Tab and its tooltip also shows
  on keyboard focus and on a long press. Only a control that can never work on this page (no engine, not
  shipped, not this page's job) is left out; one that cannot work *yet* is shown disabled.
  Measured: disabled ink 1.5:1 to 2.5:1 against its ground; resting ink >= 4.5:1 (text) or >= 3:1 (icons).
- **Segmented control** (`.fw-seg`): connected track, selected item = `--fw-sel-bg` + `--fw-sel-shadow`.
  For 2-4 mutually exclusive values (Off · On, Fit · Fill · Stretch).
- **Select** (`.fw-select`): the only dropdown style; chevron; width by its longest option + 48 px or the
  row. No native `<select>` look, no loose button rows used as a choice. A menu button (opens a `.fw-menu`,
  e.g. Cut's Sound and Subtitles) wears the same chrome: border, fill, chevron.
- **Field** (`.fw-input`, `.fw-num`): 28 px, well surface, inset shadow; numeric fields carry their unit and
  steppers inside the frame; width by content (<= chars + unit + 3 ch, <= 120 px) unless the row is the field.
- **Every setting has a reset to its default** (section reset icon or double-click on the value).

### History row (`src/shared/ui/components/history-row.js`)
One pattern on every page: 14 px icon column (Hermes' mark or the artist's icon), what, time; Undo/Restore
on hover or focus only; a dot while a Hermes change is under review; full text in the tooltip.

### Job row (render queue, jobs list)
Job · format · state on one line. State = coloured dot + word (Waiting, Running, Done, Failed, Cancelled,
Needs your OK); a finished job whose check failed shows a warning dot. Detail lines below in meta. Actions
as secondary buttons at the end of the job. Header counts each state separately.

### Time view (Cut `.tlv`; Audio and Video lanes compose the same block)
Numbers measured in Cut at install 118 unless marked *new*.
- **Tool row** 36 px above the lanes: tools as ghost icon buttons 28 px, groups separated by 12 px space; right
  end: Lanes menu (where lanes can be chosen), zoom out, zoom in, fit. Undo/Redo live in the bar.
- **Overview** (*new*; Audio, Video lanes once zoomed): 24 px, spans the lane column only (same x as the lanes),
  view window as a neutral outline (`--fw-t2`), IN–OUT band as below. The same 24 px strip is the scrub line of
  every player without a timeline (Video take, Take A/B, Media preview): under the picture, picture width.
- **Head column** 104 px (holds a stem's full name beside its 24 px M / S pair): lane name 12 px 600 `--fw-t2`, 8 px from the left; head buttons 24 px (M, S, lock;
  Cut's 26 px is migration debt). Which lanes show is chosen in the Lanes menu, never by an eye per lane.
- **Ruler** 28 px: labels at least 84 px apart, minor ticks at least 8 px apart (`rulerTicks`); `m:ss` in Audio,
  timecode in Cut. A bar scale is a lane of its own, numbers only (never the word "bar").
- **Lane heights**: event lanes (markers, bars, sections, onsets, words, spans) 22 px; curve lanes (level,
  novelty, melody) 32 px; sound lanes (clip, stem, take) 44 px, a take row 52 px; one source waveform 220 px,
  150 px while stems show (board E15), resizable by a splitter. More lanes than fit: the lane area scrolls and
  shows its scrollbar; the Lanes menu names all.
- **Grid thinning**: beat lines only at >= 12 px spacing, bar lines at >= 8 px, otherwise every 2^n-th bar.
  Audio (board 2, deliberate): bar lines thin to the Bars lane's number step (>= 28 px apart; at song zoom on
  a long song every 8th bar at 1600 px), because an 8 px bar grid reads as a barcode at song zoom (Logic thins its grid
  with the ruler). Cut keeps the 8 px floor.
- **Colour** (`timeline-palette.js`, theme variables only): sound `--ui-cyan`; markers `--ui-yellow`; Hermes
  `--ui-purple` (dashed outline 6/4 on what Hermes changed); playhead and selection neutral (base); section
  fill base 8 %; data curves and events `--fw-t2`; a muted lane at 40 % opacity. Besides the primary and the
  focus ring the accent marks only the IN–OUT range: band 12 %, 1 px edges, 12 px grab, cursors |◀ ▶| (E17).
- **Transport** (`.tlt`) 36 px under the work, one per player, the same on Video, Take A/B, Cut, Deliver and
  Audio: timecode left (14 px 600 tabular), ghost icons centred (To start, frame step, Play/Pause Space, Play
  IN–OUT where the page has a range); right end: Loop, Volume, Full screen (Full screen only over a picture).
  Audio's typed IN · OUT · Length `.fw-num` fields (E17) sit before that right-end group. No slider in the bar.
- **Time in text** (Cut, Deliver, Video): a position is SMPTE timecode (`01:00:04:12`). An OUT names the last
  frame included (as Premiere shows its Out mark); every other place on the page that names that end (footer
  range, transport, inspector) names the same frame. A length is written once per surface, frame-exact, as
  `4 min 24 s 09 f` (`2 s 12 f` under a minute), never also as decimal seconds or a bare frame count (the
  frame count may sit in the tooltip). Audio writes positions and lengths as `m:ss.mmm`.
- **Audio (approved by the maintainer):** Edit ruler `m:ss` plus a Bars lane (numbers only, a number needs
  20 px before the end line). Create has no IN–OUT: its transport (the same `.tlt`) centres To start · Play/Pause ·
  Play all takes in turn; Loop and Volume sit in the right-end group, the total length just before them. A
  take head holds name and duration; loudness is a caption in the take lane. Below 900 px Audio starts with the lanes sections, bars/beats and markers; every other lane is
  one click away in the Lanes menu. The inspector Markers list starts on Marks (sections + markers); Bars and
  Beats are the other two values of its segmented control.
- **Audio board 2 (AUD-067, approved by the maintainer):** the waveform fills the free height of the lane area (>= 220 px;
  stems share it, >= 44 px each), no empty band under the lanes; peaks are drawn scaled to the song's loudest
  point. The overview shows the whole song's peaks plus the view window. The lyrics lane shows only whole words
  (a word that does not fit is a quiet mark, never cut). Additions: a level meter beside the transport while
  playing (neutral, peak hold); the transport time shows `Bar.Beat` beside `m:ss.mmm`; the Marks list has a Bar
  column; sections are coloured numbered blocks (`Verse 1`, `Chorus 2`; one hue per section kind from the theme
  palette at 18 %, name in `--fw-t1`); the stretch before Bar 1 (pickup) is shaded and never numbered (no 0 or
  negative bars; its Bar.Beat reads `–`); head M/S buttons are >= 24 px at every width; Use in Cut is sticky at
  the inspector's bottom at every height.
Measured: tool row 36, overview 24, ruler 28, head column 104, lane heights in the set above, transport 36,
tool buttons 28, head buttons 24, label spacing >= 84.

### Planning layer (Script views)
Approved by the maintainer: planning board round 2, variant (A). One shot record, several views; no new page.
- **Views**: Script's bar holds a segmented control **Write | Board | Previz** (`.fw-seg`) after the document name;
  scene list and inspector stay, only the centre changes. Previz shows once the previz lane lands. Agent:
  `script_view {view}`; the page publishes `script.view`.
- **Shot list** (Write): beside the page, one entry per Shot line: picture, number (`2.2`), size code. Nothing else.
- **Board**: per scene a head (number, heading, `n shots · s`), then a grid of cards that fills the width and reflows
  (auto-fill, card min 176 px); one "+ Shot" after the scene's last card. Drop a Media picture on a card; drag cards
  to reorder (board order is the record's, never the script's).
- **Shot card**: picture 16:9 (radius 0); line 1 `2.2` (600) + `Size · Movement · Duration` in `--fw-t2`, unset
  fields omitted; line 2 the shot text, one line, ellipsis. A count chip only when the shot holds more than one
  picture. Empty = a calm solid tile (`--fw-track`) with the picture glyph, never dashed, never "+".
- **Shot details** (inspector tab Shot; sections Pictures · Details · Elements): every field optional, one row each.
  Size: ECU, CU, MCU, MCS = Medium Close Shot, MS, MWS, FS = Full Shot, WS, EWS, Insert.
  Type: Single, Two-shot, Group, OTS, POV, Insert, Establishing.
  Angle: Eye level, High, Low, Overhead, Dutch, Ground.
  Movement: Static, Pan, Tilt, Dolly in, Dolly out, Truck, Pedestal, Crane, Arc, Zoom, Handheld.
  Equipment: Tripod, Dolly, Slider, Crane/Jib, Steadicam, Gimbal, Drone, Handheld rig (Drone is equipment, not a move).
  Lens: 18 · 24 · 35 · 50 · 85 · 135 mm or Custom (a `.fw-num` in mm). Duration in s (`.fw-num`). Notes: free text.
  Menus show the code first and the name after it. The picture appears once (Pictures section), never also in the head.
- **Versions**: an element (character, place, prop) is one record with freely named versions; each version holds
  ordered pictures, the first is the primary. A shot names elements and picks a version each (default the first).
- **Portrait** (inspector, Elements section when no shot is selected; 32 px, radius 0): the primary picture of the
  first version, else a calm tile with the initial. Click = the Media column's pick bar picks a picture for that
  version (the Cut pick bar, reused unchanged); "+" only on hover or selection.
- **Stored** in the project: `state/shot-plan.json` (`studio.shot-plan/1`, keyed by the script's shot id: details,
  `camera` for previz, pictures with optional role storyboard | keyframe | reference | previz, elements with version,
  board order) and `state/elements.json` (`studio.elements/1`). Pictures marked `shot:<id>` in Media join the record
  on read (nothing is lost). Hermes: `continuo_shot_plan_read|write`, `continuo_elements_read|write`.
Measured: board grid has no horizontal scroll at 496-1920; card picture 16:9; one primary per surface.


### Previz (Script view)
Approved board: planning round 2 panels 6a/6b/6c. Third segment of **Write | Board | Previz**; works on the selected scene.
- **One set per scene, every shot a camera in it.** The set (`state/previz.json`, `studio.previz/1`) holds shared geometry
  (floor, walls, boxes) and **figure instances** (`fig-…`, optional element + version, neutral grey mannequin, pose stand |
  sit) plus sparse per-shot overrides of a figure's position, turn and pose. It never holds a camera.
- **The shot record is the only camera authority**: `camera {lens_mm, sensor_w_mm, aspect, roll_deg, start {pos, at},
  end? {pos, at}}`; metres, y up, right-handed; height = `start.pos[1]`; one lens field (`details.lens` mirrors it).
- **Layout**: the view (16:9 frame, dimmed context, thirds) in the centre; the scene's shots as a strip below (one cell per
  shot); the active shot's camera drives the view. No readouts on the canvas.
- **Inspector** (tab Shot): Top view (drag camera, figures, boxes; top view only here, never over the frame) · Camera
  (lens 18 · 24 · 35 · 50 · 85 · 135 mm, height; Key Start | End when the shot moves) · Figures (place, turn) · Set (+ Box).
- **Keep frame** stores the view as a picture with role **Previz** on the shot: a composition reference, **never a
  keyframe or first frame**. Kept = quiet "Frame kept"; a change of camera, figures or set = "Update frame".
- **Moving shot**: Movement other than Static gives Start and End; ▶ plays start → end over the shot's Duration.
- **Hermes**: `continuo_previz_*` read, camera, figure, block scene. A block is one proposal (before/after); the Hermes
  line offers Undo / Dismiss like Hermes' script edits; changed shots carry the Hermes mark.
- **Guide seam** (no UI): one pure `evaluate(scene, shot, t)` feeds the view and a normal-map `motion_guide` export at an
  explicit width × height, rational fps and frame count.

### Menu (`.fw-menu`), dialog (`.fw-dlg`), toast (`.fw-toast`)
Prefer the Hermes SDK component (DropdownMenu, Dialog) when one exists; these classes are the fallback and
follow the same roles. Tooltips are always the Hermes tooltip (SDK `Tip`), never the native `title` tooltip.
Menu items 28 px. A toast carries one value and at most one action.

## Shared components (approved)

Source: the UI approval round, measured on the sample project "Harbour film" and approved by the maintainer:
points 2-10 approved, point 1 changed (one filter button instead of a second dropdown), questions 1-8 answered A.
Measurements and file:line refer to `desktop/film-suite/src/` (`src/`). Each recurring part has exactly
ONE component; "Model" is the instance that already looks right and that every other page copies; "Switch"
lists the pages and places that must change. A page that keeps its own version of one of these parts is a
defect, not a variant. Register: GEM-201, GEM-202, GEM-203, GEM-204, GEM-206.

1. **Page bar** = `.fw-bar` (Bar block above). Model: Image, `src/image/module/film-suite-image-module.js:746`
   `[data-testid=fw-bar]` with `image-doc-head.js:12-15` (`fw-doc-title`, `fw-undo`, `fw-redo`). 36 px, the top
   row of the work column on every page: page or document name, then Undo/Redo, then plain icon actions, groups
   by space. Switch: Video `.fsh-vbar` (`film-suite-shoot-view.js:764`, 44 px; 40 at 496), Cut `.tlv-bar` + tool
   row (`timeline-readouts.js:86`, `timeline-toolrow.js:189`: the bar moves to the top; the tool row stays above
   the lanes as the Time view tool row), Audio `.fmu-head` (`film-suite-music-view.js:389`) and `aud-head`
   (`audio-create.js:502`; the "Folder added" note with Undo / OK leaves the bar and becomes a `.fw-toast`),
   Script `.fss2-top` (`script-write.js:721`), Deliver `.tldp-cuthead` (`deliver-page.js:205`).
2. **Undo/Redo** (Q8 A) = the Image pair, ghost icons directly after the document name in the page bar, on every
   page including Video and Deliver. Model: `image-doc-head.js:14-15` `[data-testid=fw-undo]`, `fw-redo`.
   Switch: Video `fsh-tool-undo` (`film-suite-shoot-view.js:496`, in a tool group), Cut `undo` in the tool row
   (`timeline-toolrow.js:69`), Audio `aud-undo-b` (`audio-undo.js:68`, right end), Script `script-undo`
   (`script-write.js:746`, check it sits after `script-title`), Deliver (none today: add).
3. **Panel title row** = `.fw-dtabs` (Inspector block, 1), 36 px, the same for BOTH side panels: tabs where the
   panel shows different objects, otherwise `.is-title` with the panel name; icon actions at the right end.
   Model: Image `[data-testid=fim-insp-tabs]` (`shared/ui/components/inspector.js:62`, `slider.js:268`).
   Switch: Media column `.fmc-head` (`media-column.js:303`, 34 px), Video `.fsh-rtabs` (`fsh-css.js:13` 40 px,
   `fsh-css.js:226` 44 px).
4. **Media column header** (point 1 as changed, Q3 A, Q4 A). Built from blocks 3 and 7, no own button class:
   - Title row 36 px: "Media", then ghost icons Import · Search · Filter · View options · Enlarge · Hide column
     (superseded: GEM-217 made it Media · Filter · Open library · Hide; the artist's decision makes it
     **Media · Filter**, with Close (Esc) only in the narrow drawer. The library (`film-suite-media-tab`, key G) and ONE
     column toggle (`media-col-show`, pressed while shown, "Hide/Show the Media column") sit in the suite bar's left
     group, at the same place shown or hidden, on every page with the column; their glyphs differ.)
     (Close in the 496 px drawer). Import is an icon (tooltip "Import… (Ctrl+I)"), no longer a framed button.
   - **One filter button** (funnel, `media-col-filter`) opens one `.fw-menu` with two groups: **Show** (single
     choice: All media, Kept, In the cut, Not in the cut, Imported, Running, Failed, Rejected; the two cut
     entries only when the project has a cut) and **Type** (ticks: Pictures, Videos, Sound; none ticked = all).
     The rating filter it holds today stays in the same menu. No "All media" dropdown, no loose type icons.
   - While any filter is active the funnel shows its pressed state (`--fw-sel-bg`) and ONE quiet meta line under
     the title row names what is shown and the count ("Kept · Pictures · 11"); with no filter there is no line.
   - Footer = count + running jobs only ("7 results · 1 running", "6 of 7 results"); nothing else.
   Model: none yet (block 3 for the row, the Image bar's ghost icons for the buttons, Cut's `.fw-menu`
   `timeline-toolrow.js:131` for the menu). Switch, all pages with the column (Image, Video, Audio, Cut, Script;
   drawer at 496): `fmc-ib` (`media-column.js:58`), native `fmc-select` `media-col-bin` (`:317`), the three type
   toggles `.fmc-types` (`:319`), `fmc-btn` `media-col-import` in the footer (`:346`). The Media library view
   (`fsp-m-*`) is not part of this decision.
5. **Drag grip and remembered width** = `PaneSplitters` + `usePaneWidths` (`shared/ui/components/panes.js:60`,
   `.fw-split`) on BOTH side panels of every page; Media column 200-480 px, right panel 220-520 px; width
   remembered per page and pane. Model: Cut `[data-testid=media-col-split]` and `fw-split-insp`. Switch:
   `media-column.js:302` (handle only when `cutOn`), Image (`film-suite-image-module.js:644`) and Video
   (`film-suite-shoot-view.js:668`) pass `dockOpen:false`, Audio has no splitter (`film-suite-music-view.js`).
   **No gutter**: the work starts at the Media column's edge, one 1 px line between; the Image 37 px strip (grid
   ends x 255, stage starts x 292 on image, image-empty, image-survey) is removed.
6. **Transport** = `TransportBar` `.tlt` (`timeline/preview/timeline-transport-bar.js:24`), one per player, 36 px,
   timecode left, buttons centred (group centred within ±1 px), right end Loop · Volume · Full screen, no slider.
   Model: Cut `[data-testid=tl-transport]`. Switch: Video `.fsh-bar` (`fsh-takes-limit.js:285`, 40 px) and its
   idle copy `fsh-transport` (`shot-strip.js:106`); Take A/B `.frv-bar` (`take-review.js:283`, 28 px): the
   transport is the `.tlt`, and I · O · note field · "Add note" move into their own row directly below it; Audio
   Edit (`music-bridge-snapshot.js:545`, re-uses the classes: import the component), Audio legacy
   `mpro-transport` (`:709`), Audio Create `mus-tp` (`audio-create.js:513`, `music-create.js:402`); Deliver
   already uses it (`deliver-page.js:212`). Also: Continue (`take-in-window.js:88`), control viewer
   (`control-viewer.js:165`), Media preview's native `<video controls>` (`normalize-media-item.js:315`).
7. **Scrub without a timeline** (Q1 A) = the 24 px Overview strip of the Time view under the picture, picture
   width; click or drag to jump; never a browser range input. Model: Audio `[data-testid=mpro-overview]`
   (`music/pro/music-pro-overview.js:29`). Switch: `fsh-scrub` (`fsh-takes-limit.js:290`), `fsh-in-scrub`
   (`take-in-window.js:100`), Take A/B `review-track` (`take-review.js:277`), `fsp-ctl-scrub`
   (`control-viewer.js:169`), `fsp-srcmon-scrub` (`timeline-source-monitor.js:124`), Media preview.
8. **Suite bar** (point 10, Q2 A) = `FrameBar` `.fsb` (`page/frame/frame-bar.js:201`, `[data-testid=frame-bar]`),
   the one bottom bar: 36 px high, tabs 28 px high and square when icon-only (`.fsb-tab`, `frame-bar.js:179`;
   today 34 px with 28×26 tabs), top line `--fw-line` (today an 8 % mix). Every page.
9. **Right panel on Video** (point 7): tab row 36, controls 28 like every other page. Model: Image
   `fim-insp-tabs` with FwSelect `.fw-select` (`slider.js:263`) and FwSeg `.fw-seg` (`slider.js:193`). Switch:
   `.fsh-rtabs` (`fsh-css.js:13`) and `.fsh-dock .fw-dtabs` (`fsh-css.js:226`), Mode `.fsh-mode-switch`
   (32 px measured), `.fsh-model-sel` (`fsh-css.js:44`, 32 px), `.fsh-count-n` (36 px measured).
10. **Tooltip** (Q5 A) = the Hermes tooltip (SDK `Tip`) everywhere, also for "action · reason"; never the native
    `title` tooltip. Model: none in the suite yet (every tooltip is `title` today; the SDK stand-in passes
    children through). The shared button, select and seg blocks take the tooltip text and render `Tip`, so pages
    switch by using the blocks. Switch: every page.
11. **Empty area** (Q6 A) = one shared quiet well in `src/shared/ui/`: a faint icon (`--fw-t3`) and exactly one
    button naming the next step ("Import…"), no title, no sentence. Model: none yet (nearest: Deliver
    `tl-deliver-queue-empty`). Switch: Media column `media-col-empty` (`media-column.js:336`, drops "Nothing
    matches this filter."), Media library details, Cut (`tl-empty`, 4 kinds), Audio `fmu-empty` + "Choose
    track…", Script ("No script in this project" with two buttons → one), Video empty and take panel, Image empty
    stage / box / LoRA / style browser, Jobs (`frame-bar.js:86`), Deliver queue.
12. **Disabled** (point 8, Q7 A) = Controls block "Disabled": 40 % in place, tooltip "action · reason", reachable
    by Tab (so `aria-disabled`, not the bare `disabled` attribute) and readable on focus and long press. Model:
    Image `[data-testid=fw-undo]` faded state; the reason text is new everywhere. Switch: Audio `aud-undo-b`
    (`audio-undo.js:76`, opacity 1 with 54 % ink), `fw-tlbtn` in Cut and Audio tool rows (opacity 1), disabled
    primary Generate `fim-generate` / `fsh-generate` (opacity 1), `fsb-project` (55 %), lightbox `lb-prev` /
    `lb-next` (25 %, `media-compare.js:254`), `fsv-remove` (raw fill), Video `fsh-view`, `fsh-star`,
    `fsh-idle-play`. The Video transport before the first take is shown disabled, not hidden.
13. **Menu button and fw- class** (point 9, rule 3 below): every Suite button, select and menu button carries an
    `fw-` class itself. Model: Cut "Size" `.fw-select` `[data-testid=tl-insp-size]` (`timeline-inspector.js:145`).
    Switch: Cut/Deliver `tlv-tog` `tl-add-sound` and `tl-subs-menu-btn` (keep icons, gain border, fill and
    chevron), Image `fim-model-fam` (`fim-family`), Media library `fml-select` and the unclassed
    `media-layer-filter`, `fsp-m-btn` (`control-viewer.js:167`), Video `fsh-view`, `fsh-star`, `fsh-slot-x`, the
    Audio folder note's Undo / OK.

### Design gate (GEM-205)
The gate measures DOM geometry, never screenshots by eye, on the inventory pages (audio, cut, deliver, image,
image-empty, image-survey, media-library, media-preview, script, start, video, video-compare, video-empty) at
1456 and 496, dark and light, and fails on any page that misses a line: (1) page bar: one bar per page, top of
the work column, height 36, 0 framed action buttons, group gaps >= 12; (2) Undo/Redo: the first two controls
after the document name, present on all pages with a document incl. video* and deliver; (3) both panel title
rows height 36 and the same top y; (4) Media header: no `<select>` and no type toggles in the column, one filter
button, Import in the title row, footer text matches `^\d+( of \d+)? \w+( · \d+ running)?$`, filter line present
only while a filter is set; (5) a `.fw-split` on both sides of every page with side panels, drag changes width
within 200-480 / 220-520 and survives a page switch and reload; gap between Media column and work <= 1 px;
(6) every player's transport is a `.tlt`, height 36, timecode left, button group centred ±1 px, no
`input[type=range]` inside; Take A/B note row below it; (7) no `input[type=range]` and no `video[controls]` on
any page; scrub strip height 24 under the picture; (8) suite bar height 36, tabs height 28, icon tabs square,
top line colour = `--fw-line`; (9) video tab row 36, Mode, model and count controls 28; (10) every control with a
tooltip opens the Hermes tooltip element on hover and focus, 0 native `title` tooltips on chrome; (11) an empty
area holds 1 button and 0 text nodes besides its label; (12) every disabled control: opacity 0.4 (ink 1.5:1 to
2.5:1), in the Tab order, tooltip text matches `^.+ · .+$`; (13) 0 buttons, selects or menu buttons without an
`fw-` class (design-grammar.cjs rule 3).

## 3. Rules for code

1. Pages use the blocks; new CSS on a page may position and size its own layout, never redefine a block's
   colour, border, radius, height or type. A block that cannot do what a page needs is extended in
   `src/shared/ui/`, here, and in the grammar check, in the same change.
2. Tokens only: no raw colour, radius, font-size or control height (design-ratchet; counts only go down).
3. Every Suite button (and select, and menu button) carries an `fw-` class itself; sitting inside `.fw` or
   carrying only an area class (`tlv-tog`, `fsp-m-btn`) is not enough. The page-live harness paints unclassed
   buttons with a stand-in for the host's Tailwind buttons; an unclassed button therefore renders wrong in
   the checks and outside the Suite's own look in the app.
4. Every UI action has an agent tool with the same result, and the reverse.
5. Measure, do not trust vision: DOM geometry and pixels at 496-1920 px, light and dark.

## 4. Changing the design

1. Change the token or block here and in `src/shared/ui/`.
2. Run the gallery section of page-live (`--only DesignGallery`), light and
   dark, 496 and 1600; look at the gallery shots in full resolution.
3. A new block: board → artist's approval → entry here → implementation → grammar check entry.

## 5. Enforcement

- `checks/design-ratchet.cjs`: raw colours, radii, font sizes, heights per file; counts only go down.
- `checks/lib/design-grammar.cjs` (wave 15): the measured lines above; every page-live section that shows an inspector calls it.
- page-live `DesignGallery`: every block in every state, light and dark, 496-1600 px; reference and test in one.
