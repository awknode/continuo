// Deliver's Render settings (board E7-pro, left column; Tafel 4c: no preset tiles, lane w16-dlv CUT-087, like Resolve's
// Deliver the settings start with Name and Location and the format is one dropdown): Name, Location + Browse…, tabs
// Video · Audio · File, Format / Codec / Quality (resolution and rate locked from the timeline with
// their origin), loudness target + true-peak ceiling, Check before render (red blocks the button,
// Locate…), Writes, range and Add to render queue. Hints live in the check only; no explanatory text.
import { useEffect, useState } from "../../shared/util/react.js";
import { FwButton, FwNumber, FwSection, FwTabs } from "../../shared/ui/primitives/slider.js";
import { PropRow, PropValue } from "../../shared/ui/components/inspector.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { $shootContext } from "../../shared/api/state.js";
import { ProjectOutputRefusal, chooseProjectOutput, projectOutputText, useProjectOutput } from "../../project/settings/project-output.js";
import { useValue } from "@hermes/plugin-sdk";
import { lastFrameTc, lengthText } from "../view/timeline-readouts.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { CODECS, DEFAULTS, FORMAT, FORMATS, LOUDNESS, LRA, QUALITIES, rangeText, rulePackageName, settingsSummary, subtitleMode, writesFiles, writesFolder } from "./deliver-formats.js";

const TABS = [{ id: 'video', label: 'Video' }, { id: 'audio', label: 'Audio' }, { id: 'file', label: 'File' }]

// Lane w16-dlv (GEM-088, Tafel 4c): every row is the shared PropRow (68 px label column), every fixed value a locked
// PropValue (lock glyph, never a greyed field).
const row = (label, control, key, attrs = {}) => jsx(PropRow, { label, testid: attrs.testid, children: attrs.off ? jsx('span', { className: 'tld-off', 'aria-disabled': 'true', children: control }) : control }, key)
const locked = (text, title, testid) => jsx(PropValue, { locked: true, lockTitle: title, testid, title, children: text })

/** A native select with option groups (Format: Movie · Timeline), themed like FwSelect. */
function GroupSelect({ label, value, options, onChange, testid, disabled = false, title, id }) {
  const groups = [...new Set(options.map(o => o.group || ''))]
  const opt = o => jsx('option', { value: o.id, title: o.title, disabled: Boolean(o.disabled), children: o.label }, o.id)
  // w36-disabled GEM-204: an off select stays focusable (aria-disabled; a change is ignored) and keeps its reason.
  return jsx('select', { className: 'fw-select', id, 'aria-label': id ? undefined : label, 'data-testid': testid, value, 'aria-disabled': disabled ? 'true' : undefined, title, onChange: e => { if (!disabled) onChange(e.target.value) },
    children: groups.length > 1 ? groups.map(g => jsx('optgroup', { label: g, children: options.filter(o => (o.group || '') === g).map(opt) }, g)) : options.map(opt) })
}

/** Check before render: one line per finding; offline blocks (red, Locate…), the rest warn. */
/** Lane p6-cut (cut decision 13, CUT-096): the black tail. The picture ends before the timeline (a long song): one fact
 *  row with both ends; null when the render range already stops at the picture. Entire timeline stays the default. */
function blackTail(model, range) {
  const pic = model.cutEnd || 0, end = range ? range.out : model.length
  if (!pic || pic >= end) return null
  const song = model.music && !model.music.empty && model.music.end === model.length
  return { picture: pic, text: `Picture ends ${lastFrameTc(model, pic)} · ${song ? 'song' : 'timeline'} ${lastFrameTc(model, model.length)}`,
    black: `${lengthText(end - pic, model.rate)} black after the picture` }
}

// w17-pcut (CUT-120, DESIGN.md "Time in text"): the black's length is a length like every other one, frame-exact
// ("3 min 51 s 18 f"); p8-cut's "to the second" (CUT-102) gave way to the one notation.

/** Lane p9-cut (CUT-107): `text` cut in the middle: the start shrinks, the tail of the first name (its number, stamp
 *  and extension: the part that tells two packages apart) stays whole. Owner after p9-cut: what follows the first name
 *  (", audio/ (mix + stems), manifest.json") gives way first, with an ellipsis; the name's head shrinks next; nothing
 *  is cut hard (live 1600: the line began at "_1_…" and ended in "ma"). */
const MID_TAIL = 22
function midCut(text, first) {
  const at = Math.max(0, text.indexOf(first)), end = at + first.length
  const cut = Math.max(at, end - MID_TAIL)
  return [jsx('span', { className: 'tld-mid-a', children: text.slice(0, cut) }, 'a'), jsx('span', { className: 'tld-mid-b', children: text.slice(cut, end) }, 'b'),
    end < text.length ? jsx('span', { className: 'tld-mid-c', children: text.slice(end) }, 'c') : null]
}

/** The block items of a check as one reason: "1 picture clip offline", "12 picture clips, 1 sound clip offline". */
function blockReason(items) {
  return (items || []).filter(i => i.severity === 'block').map(i => {
    const m = String(i.message || '').replace(/\.$/, '')
    return i.code === 'offline' ? m.replace(/^Offline: /, '') + ' offline' : m
  }).filter(Boolean).join('; ')
}

/** The warning count Check before render shows (the same rows CheckList draws). */
function checkWarnings(check, settings, model, range) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  let n = check.items.filter(i => i.severity !== 'block' && i.severity !== 'ok').length
  if (blackTail(model, range)) n += 1
  if (f.kind === 'film' && settings.format === 'mp4' && settings.quality === 'lossless') n += 1
  return n
}

function CheckList({ check, settings, model, onLocate, compact, range = null, onPictureRange = null }) {
  const f = FORMAT[settings.format]
  const [open, setOpen] = useState(false)
  if (!check || check.state === 'running') return jsx('div', { className: 'tld-check', 'data-testid': 'tl-deliver-check', 'data-state': 'running', children: jsx('span', { className: 'tld-ci', children: 'Checking…' }) })
  if (check.state === 'error') return jsx('div', { className: 'tld-check', 'data-testid': 'tl-deliver-check', 'data-state': 'error', children: jsxs('span', { className: 'tld-ci is-warn', title: check.message, children: [jsx('span', { className: 'tld-mark is-warn', 'aria-hidden': 'true', children: jsx(FwIcon, { name: 'alert' }) }, 'b'), `Not checked: ${check.message}`] }) })
  const items = []
  const blocks = check.items.filter(i => i.severity === 'block')
  // Lane w25-cutfix (CUT-182): an offline clip outside the range (offline_outside) never reads as all online.
  if (!blocks.length && check.sources && !check.items.some(i => i.code === 'offline_outside')) items.push({ sev: 'ok', text: `All ${check.sources} sources online`, key: 'ok' })
  // w35-ui item 14 (critic run 2 #11): an offline row names the clips it means (their cut labels, two at most + count)
  const labelOf = new Map((model.tracks || []).flatMap(t => (t.items || []).map(i => [i.id, i.label])))
  for (const item of check.items) {
    // An item without a clip list (an answer from an older backend) is still a row: the page never falls over on it.
    const it = Array.isArray(item.clips) ? item : { ...item, clips: [] }
    let text = it.message
    const names = it.code === 'offline' || it.code === 'offline_outside' ? it.clips.map(id => labelOf.get(id)).filter(Boolean) : []
    const clipNames = names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : ''
    if (it.code === 'rate_mismatch' && f.kind !== 'film') text = `${it.clips.length} ${it.clips.length === 1 ? 'clip' : 'clips'} at ${it.message.split(' at ')[1].split(' on ')[0]} ${it.clips.length === 1 ? 'stays' : 'stay'} native`
    items.push({ sev: it.severity === 'block' ? 'block' : 'warn', bi: it.severity === 'block' ? items.filter(x => x.sev === 'block').length : -1, text, title: it.hint || '', clipNames, locate: it.code === 'offline' && it.fix === 'locate' ? it : null, key: it.code + it.clips.join() })
  }
  const tail = blackTail(model, range)
  if (tail) items.push({ sev: 'warn', text: tail.text, sub: tail.black, title: `${tail.black}: ${tail.text}`, tail, key: 'tail' })
  if (f.kind === 'film' && settings.format === 'mp4' && settings.quality === 'lossless') items.push({ sev: 'warn', text: 'Lossless does not decode in DaVinci Resolve (free)', key: 'lossless' })
  const warns = items.filter(i => i.sev === 'warn').length
  if (compact && !open && !blocks.length) {
    return jsx('div', { className: 'tld-check', 'data-testid': 'tl-deliver-check', 'data-state': check.ok ? 'ok' : 'blocked', 'data-warnings': String(warns), children:
      jsx('button', { type: 'button', className: 'tld-checkbtn', 'data-testid': 'tl-deliver-check-open', title: 'Show the check', onClick: () => setOpen(true), children: [jsx('span', { className: warns ? 'tld-mark is-warn' : 'tld-mark is-ok', children: jsx(FwIcon, { name: warns ? 'alert' : 'check' }) }, 'm'), warns ? `${warns} ${warns === 1 ? 'warning' : 'warnings'}` : 'All sources online', jsx(FwIcon, { name: 'chev-r' }, 'i')] }) })
  }
  return jsx('ul', { className: 'tld-check', 'data-testid': 'tl-deliver-check', 'data-state': check.ok ? 'ok' : 'blocked', 'data-warnings': String(warns), 'aria-label': 'Check before render', children: items.map(i =>
    jsxs('li', { className: `tld-ci is-${i.sev}${i.tail && onPictureRange ? ' has-act' : ''}`, 'data-sev': i.sev, title: i.title || i.text, children: [
      jsx('span', { className: `tld-mark is-${i.sev}`, 'aria-hidden': 'true', children: i.sev === 'ok' ? jsx(FwIcon, { name: 'check' }) : i.sev === 'block' ? '×' : jsx(FwIcon, { name: 'alert' }) }, 'm'),
      i.sub ? jsxs('span', { className: 'tld-cc', children: [jsx('span', { className: 'tld-ct', children: i.text }, 't'), jsx('span', { className: 'tld-cs', 'data-testid': 'tl-deliver-black', children: i.sub }, 's')] }, 'c')
        // A block row's text is the button's description (lane p12-cut, GEM-007: the fact once, no screen-reader copy).
        : jsx('span', { className: 'tld-ct', ...(i.sev === 'block' ? { id: 'tld-blocked-' + i.bi, 'data-testid': 'tl-deliver-blocked' } : {}), children: i.clipNames ? [i.text, jsx('span', { className: 'tld-cn', 'data-testid': 'tl-deliver-offline-clips', title: i.clipNames, children: ' · ' + i.clipNames }, 'n')] : i.text }, 't'),
      i.locate ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-deliver-locate', title: 'Locate the moved file', onClick: () => onLocate(i.locate), children: 'Locate…' }, 'l') : null,
      i.tail && onPictureRange ? jsx(FwButton, { variant: 'ghost', icon: 'range-picture', className: 'tld-act', 'data-testid': 'tl-deliver-picture-range', title: 'Set range to picture', onClick: () => onPictureRange(i.tail.picture), children: 'Range: picture' }, 'r') : null
    ] }, i.key)) })
}

/** The minute clock for the resolved file name (the backend stamps the time it starts writing). Lane w34-fix (CUT-200):
 *  the Writes name never ticks while the artist reads it: the time is the current minute (seconds 00) and moves only
 *  when the minute changes (Resolve's Deliver shows a fixed file name). */
const minuteOf = ms => Math.floor(ms / 60000) * 60000
function useNow() {
  const [now, setNow] = useState(() => minuteOf(Date.now()))
  useEffect(() => {
    let t = 0
    const next = () => { t = setTimeout(() => { setNow(minuteOf(Date.now())); next() }, 60000 - (Date.now() % 60000) + 50) }
    next()
    return () => clearTimeout(t)
  }, [])
  return now
}

function RenderSettings({ model, settings, set, reset, name, check, range, onBrowse, onAdd, adding, addNote, compact, onLocate, running = null, onShow, onPictureRange = null, subtitles = 0 }) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  const film = f.kind === 'film'
  const blocked = Boolean(check && check.state === 'done' && !check.ok)
  // Lane p9-cut (CUT-105, maintainer review): a blocked check names its reason on the button like every refusal
  // ("Add to render queue: 1 picture clip offline").
  const why = blocked ? blockReason(check.items) : ''
  // p0-fix item 1: a cut with no clips and no song has nothing to render: the primary is disabled, nothing else says so.
  const nothing = !model.clipCount && !(model.music && !model.music.empty)
  // w35-ui item 12: the check row reads Checking… and nothing else holds the action back (an empty cut stays disabled)
  const checking = (!check || check.state === 'running') && !nothing && !adding
  const fps = model.fps % 1 ? model.fps.toFixed(3) : String(model.fps)
  const [expanded, setExpanded] = useState(false)
  const now = useNow()
  // A typed name wins; otherwise the project rule's name (PRJ-015), as /projects/timeline/export writes it.
  const rule = name ? '' : rulePackageName(check, now)
  // Lane p9-cut (PRJ-017): until the check names the rule's package, Writes shows no file name (never the timeline's
  // name as a stand-in); the line keeps its height. A typed name is known at once.
  const pending = !name && !rule && (!check || check.state === 'running')
  const files = writesFiles(settings, model, name || rule, subtitles)
  // Lane p13-prj item 2b (PRJ-001; Resolve Deliver: Location defaults to the project's render folder): without a typed
  // location the render goes to the project's one output folder (Project settings), and Location and Writes show it.
  const project = (useValue($shootContext) || {}).project || null
  const projectOut = useProjectOutput(project)
  const where = settings.folder || projectOutputText(projectOut, project && project.name) || 'output'
  const into = rule ? `${where}/${rule}` : writesFolder({ ...settings, folder: where }, model, name, now)
  // Location: one framed field with Browse as an icon inside it (cut decision 12).
  const location = jsxs('div', { className: 'tld-inline tld-field', children: [
    jsx('span', { className: 'tld-val tld-path', 'data-testid': 'tl-deliver-folder', title: settings.folder ? `${settings.folder} (double-click resets to the project's output folder)` : projectOut ? `${projectOut.folder} (the project\u2019s output folder, Project settings)` : 'The project\u2019s output folder (Project settings)', 'data-default': settings.folder ? 'false' : 'true', 'data-path': settings.folder || (projectOut ? projectOut.folder : ''), onDoubleClick: () => set({ folder: '' }), children: settings.folder || projectOutputText(projectOut, project && project.name) || 'Project · output' }, 'v'),
    jsx('button', { type: 'button', className: 'tld-browse fw-b', 'data-testid': 'tl-deliver-choose', 'aria-label': 'Browse', title: 'Browse for a folder in the project’s media folders', onClick: onBrowse, children: jsx(FwIcon, { name: 'folder' }) }, 'c')
  ] })
  // w34-fix item 3 (BCK-226): without a typed location the render goes to the project's output folder; when this computer
  // does not trust it, Location says why in one line and offers the picker (written as the project's output folder).
  const refusedWhy = !settings.folder && projectOut && projectOut.reason ? projectOut.reason : ''
  const locationCell = refusedWhy ? jsxs('div', { className: 'tld-loc', children: [location, jsx(ProjectOutputRefusal, { reason: refusedWhy, onChoose: () => void chooseProjectOutput(project), testid: 'tl-deliver-folder-refused' }, 'why')] }) : location
  const video = [
    row('Format', jsx(GroupSelect, { label: 'Format', testid: 'tl-deliver-format', value: settings.format, options: FORMATS, onChange: v => set({ format: v }) }), 'fmt'),
    film ? row('Codec', jsx(GroupSelect, { label: 'Codec', testid: 'tl-deliver-codec', value: settings.format === 'mov' ? settings.master : 'h264', options: CODECS[settings.format], disabled: settings.format === 'mp4', title: settings.format === 'mp4' ? 'Codec · MP4 renders H.264' : undefined, onChange: v => set({ master: v }) }), 'codec')
      : row('Media', locked(`${files.find(x => x.startsWith('media/')).replace(/^media\/ \((.*)\)$/, '$1')} · picture only`, 'Video-only copies of the takes in media/', 'tl-deliver-media'), 'media'),
    film && settings.format === 'mp4' ? row('Quality', jsx(GroupSelect, { label: 'Quality', testid: 'tl-deliver-quality', value: settings.quality, options: QUALITIES, onChange: v => set({ quality: v }) }), 'q') : null,
    row('Resolution', locked(`${model.format.width} × ${model.format.height} · timeline`, 'From the timeline (Cut › Format)', 'tl-deliver-res'), 'res'),
    row('Frame rate', locked(`${fps} fps · timeline`, 'From the timeline (Cut › Format)', 'tl-deliver-fps-rate'), 'fps'),
    // Lane w23-subs (CUT-011, Resolve Deliver > Subtitle Settings: separate file SRT/WebVTT or burn into video): only for a
    // cut with subtitles. Burn in draws them into the picture exactly as the Cut viewer shows them.
    subtitles > 0 ? row('Subtitles', jsx(GroupSelect, { label: 'Subtitles', testid: 'tl-deliver-subs', value: subtitleMode(settings, f),
      options: [{ id: 'files', label: 'SRT + WebVTT files', title: film ? 'SubRip and WebVTT beside the film' : 'SubRip and WebVTT beside the package (FCPXML also carries captions)' },
        ...(film ? [{ id: 'burn', label: 'Burn in + files', title: 'Draw the subtitles into the picture, as the viewer shows them; the files too' }] : []), { id: 'off', label: 'Off', title: 'No subtitles in this delivery' }],
      title: `${subtitles} ${subtitles === 1 ? 'subtitle' : 'subtitles'} on ST1`, onChange: v => set({ subtitles: v }) }), 'subs') : null
  ]
  const audio = [
    row('Loudness', jsx(GroupSelect, { label: 'Loudness target', testid: 'tl-deliver-loud', value: settings.loudness, options: LOUDNESS, disabled: !film, title: film ? 'Integrated loudness of the film, measured after rendering' : 'Movies only', onChange: v => set({ loudness: v }) }), 'lt'),
    film && settings.loudness === 'custom' ? row('Target', jsx(FwNumber, { label: 'Loudness target LUFS', testid: 'tl-deliver-lufs', value: settings.customLufs, min: -40, max: -5, step: 1, onCommit: v => set({ customLufs: v }) }), 'lc') : null,
    row('LRA', jsx(GroupSelect, { label: 'Loudness range (LRA)', testid: 'tl-deliver-lra', value: settings.lra || '11', options: LRA, disabled: !film || settings.loudness === 'off', title: !film ? 'Movies only' : settings.loudness === 'off' ? 'Set a loudness target to limit the range' : 'Loudness range (LRA) the film is brought inside', onChange: v => set({ lra: v }) }), 'lra'),
    row('True peak', jsx(FwNumber, { label: 'True-peak ceiling dBTP', testid: 'tl-deliver-ceiling', value: settings.ceiling, min: -12, max: 0, step: 0.5, onCommit: v => set({ ceiling: v }) }), 'tp', { off: !film }),
    row('Codec', locked(film ? (settings.format === 'mov' ? 'PCM 24-bit · 48 kHz' : 'AAC 256 kb/s · 48 kHz') : 'None in media/', 'From the format', 'tl-deliver-acodec'), 'ac')
  ]
  const fileTab = jsx('ul', { className: 'tld-files', 'data-testid': 'tl-deliver-files', 'aria-label': 'Files', children: files.map(x => jsx('li', { className: 'tld-val', title: x, children: x }, x)) })
  const tab = settings.tab || 'video'
  const full = !compact || expanded
  // Sections (Tafel 4c): Check before render with its state as the value, Writes with what it writes as the value.
  const [openCheck, setOpenCheck] = useState(true)
  const [openWrites, setOpenWrites] = useState(false)
  const warnN = check && check.state === 'done' ? checkWarnings(check, settings, model, range) : 0
  const checkValue = !check || check.state === 'running' ? 'checking' : check.state === 'error' ? 'not checked' : blocked ? 'blocked' : warnN ? `${warnN} ${warnN === 1 ? 'warning' : 'warnings'}` : 'ready'
  const shownFiles = files.filter(x => !x.startsWith('media/') || !film)
  const nDirs = files.filter(x => /\/(\s|$)/.test(x)).length, nFiles = files.length - nDirs
  const checkSec = jsx(FwSection, { id: 'check', icon: 'info', title: 'Check before render', value: checkValue, valueTestid: 'tl-deliver-check-value', open: openCheck, onToggle: () => setOpenCheck(o => !o), testid: 'tl-deliver-check-sec', className: blocked ? 'is-block' : warnN ? 'is-warn' : '', children: jsx(CheckList, { check, settings, model, onLocate, compact, range, onPictureRange }) }, 'check')
  const writesSec = !compact ? jsx(FwSection, { id: 'writes', icon: 'folder', title: 'Writes', value: `${nFiles} ${nFiles === 1 ? 'file' : 'files'}${nDirs ? ` · ${nDirs} ${nDirs === 1 ? 'folder' : 'folders'}` : ''}`, valueTestid: 'tl-deliver-writes-value', open: openWrites, onToggle: () => setOpenWrites(o => !o), testid: 'tl-deliver-writes-sec', children:
    // w17-pcut (CUT-107/115, maintainer review, Tafel 4c Files/Into): one row per written file, its name shortened in the
    // MIDDLE (number, stamp and extension stay); below it once "into <folder>", the folder shortened at its START;
    // the full path in each tooltip. Nothing is cut hard at the artist's 195 px column, at 840 or at 1600.
    jsxs('div', { className: 'tld-writes', 'data-testid': 'tl-deliver-writes', children: [
      jsx('ul', { className: 'tld-wfiles', 'data-testid': 'tl-deliver-wfiles', 'aria-label': 'Files', title: pending ? undefined : files.join('\n'),
        // while the check runs, as many blank rows as the list will have: Writes keeps its height (P9Cut, PRJ-017)
        children: pending ? shownFiles.map((_, n) => jsx('li', { className: 'tld-val tld-wfile', children: '\u00a0' }, 'p' + n)) : shownFiles.map(f => jsx('li', { className: 'tld-val tld-mid tld-wfile', 'data-testid': 'tl-deliver-wfile', title: `${into}/${f}`, children: midCut(f, f) }, f)) }, 'f'),
      jsxs('span', { className: 'tld-val tld-path tld-into', 'data-testid': 'tl-deliver-into', 'data-pending': pending ? 'true' : undefined, title: pending ? undefined : into, children: pending ? ['\u00a0'] : [
        jsx('span', { className: 'tld-into-w', children: 'into ' }, 'w'),
        jsx('span', { className: 'tld-into-p', children: jsx('bdi', { children: into }) }, 'p')
      ] }, 'i')
    ] }) }, 'writes') : null
  const tabs = full ? jsx(FwTabs, { label: 'Render settings', tabs: TABS, value: tab, onChange: v => set({ tab: v }), testid: 'tl-deliver-tabs', tabTestid: 'tl-deliver-tab-' }, 'tabs') : null
  const panel = full ? jsx('div', { className: 'tld-tab', role: 'tabpanel', 'data-testid': 'tl-deliver-tabpanel', 'data-tab': tab, children: tab === 'video' ? video : tab === 'audio' ? audio : fileTab }, 'panel') : null
  const props = jsxs('div', { className: 'tld-props', children: [
    !compact ? row('Name', jsx('input', { className: 'fw-input', 'data-testid': 'tl-deliver-name', 'aria-label': 'Name', value: settings.name, placeholder: pending ? '' : rule || model.name, maxLength: 60, title: 'File and folder name (empty: the project’s naming rule)', onChange: e => set({ name: e.target.value }) }), 'name') : null,
    !compact ? row('Location', locationCell, 'loc') : null,
    compact ? jsxs('button', { type: 'button', className: 'tld-sum fw-b', 'data-testid': 'tl-deliver-summary', 'aria-expanded': expanded, title: expanded ? 'Hide the render settings' : 'Show the render settings', onClick: () => setExpanded(e => !e), children: [jsx('span', { className: 'tld-val', children: settingsSummary(settings, model) }, 't'), jsx(FwIcon, { name: expanded ? 'chev' : 'chev-r' }, 'i')] }, 'sum') : null,
    tabs, panel,
    compact ? row('Location', locationCell, 'loc') : null
  ] }, 'props')
  // The pinned footer (Tafel 4c): the range as a meta line, the one primary full width (36 px), its result below.
  const go = running ? jsx(FwButton, { variant: 'primary', large: true, 'data-testid': 'tl-deliver-go', 'data-show': String(running.number), className: 'tld-go', title: `These settings already render as Job ${running.number}`, onClick: onShow, children: `Show Job ${running.number} in the queue` }, 'go')
    // w35-ui item 12 (critic run 2 #6): while the check runs (the row says Checking…) the action is pending: secondary,
    // aria-disabled (it keeps focus and its tooltip), and add() ignores it; the primary comes back with the answer.
    : jsx(FwButton, { variant: checking ? 'secondary' : 'primary', large: true, 'data-testid': 'tl-deliver-go', className: 'tld-go', 'data-pending': checking ? 'true' : undefined, 'aria-disabled': checking ? 'true' : undefined, disabled: nothing || blocked || adding, 'aria-describedby': blocked ? check.items.filter(i => i.severity === 'block').map((_, n) => 'tld-blocked-' + n).join(' ') : undefined, title: why ? `Add to render queue: ${why}` : checking ? 'Add to render queue · Checking sources…' : 'Add to render queue (Ctrl+Enter)', onClick: checking ? undefined : onAdd, children: 'Add to render queue' }, 'go')
  const foot = jsxs('div', { className: 'fw-insp-f fw-ins-f tld-foot', 'data-testid': 'tl-deliver-foot', children: [
    // w17-pcut: the range wraps only between its label and its times ("Entire timeline ·" | "01:00:00:00 –" | "01:00:29:23").
    jsx('span', { className: 'tld-range', 'data-testid': 'tl-deliver-range-text', children: rangeText(model, range).split(/(?<=·|–) /).flatMap((p, i) => [i ? ' ' : null, jsx('span', { className: 'tld-range-t', children: p }, i)]).filter(Boolean) }, 'range'),
    go,
    // Check before render names each problem once (one row per problem); the button's description points at those rows.
    addNote ? jsx('span', { className: addNote.error ? 'tld-note is-block' : 'tld-note', role: addNote.error ? 'alert' : 'status', 'data-testid': 'tl-deliver-note', children: addNote.text }, 'note') : null
  ] }, 'foot')
  return jsxs('section', { className: compact ? 'tld-set fw-ins is-compact' : 'tld-set fw-ins', 'data-testid': 'tl-deliver-settings', 'aria-label': 'Render settings', children: [
    !compact ? jsxs('div', { className: 'fw-dtabs fw-ins-row is-title', 'data-testid': 'tl-deliver-settings-tabs', children: [
      jsx('h3', { className: 'fw-ins-title tld-h', children: 'Render settings' }, 'h'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      jsx(FwButton, { variant: 'ghost', icon: 'restore', 'data-testid': 'tl-deliver-reset', 'aria-label': 'Reset settings', title: 'Reset the render settings', onClick: reset }, 'r')
    ] }, 'head') : null,
    // No section here has a header action, so no action column is reserved (the value runs to the chevron).
    jsxs('div', { className: 'fw-insp-b fw-ins-b tld-body', 'data-testid': 'tl-deliver-settings-body', children: [props, checkSec, writesSec] }, 'body'),
    foot
  ] })
}

export { DEFAULTS, GroupSelect, RenderSettings }
