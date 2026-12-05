import { MediaSlotTile } from "../../shared/ui/components/workstation.js";
// Migrated declarations: original text and comments preserved.
import { providerDescriptor } from "../../catalog/descriptors.js";
import { CATALOG_KIND_HINTS, CATALOG_MEDIA_KINDS, CATALOG_ROLE_WORDS, catalogControlLabel, catalogMediaControls, catalogMediaMax } from "../../catalog/targets/derive-provider-target.js";
import { stageOpeningFrame } from "../../image/components/fim-model-header.js";
import { MEDIA_IMAGE_JOB_RE } from "../../media/feed/normalize-media-item.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { dropHasMedia, mediaStreamUrl, useThumbnail } from "../../shared/ui/thumbnails/media-stream-url.js";
import { DROP_NO_PATH, basename, dragTypes, droppedFiles, extensionOf, isUrl, pathsFromDrop } from "../../shared/util/paths/is-url.js";
import { droppedPictures, stageDroppedPictures } from "../keyframes/dropped-picture.js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// ---------------------------------------------------------------------------
// Shoot P1b: compact media for the page inspector (sketch film-suite-shoot).
// Opening -> Closing as one pair, References as one numbered tile row with a
// counter, the clip as a drop row, the sound as one line. Paths and links sit
// behind "Paths…", reorder / role / replace behind each item's ⋯ menu. The
// classic pane keeps CatalogMediaSlots; class names here are fsm-* so the
// classic CATALOG_UI_CSS never styles them. Pictures dragged from the Bin go
// through stageOpeningFrame like "Use in Shoot"; Bin clips carry no file path
// yet, so only pictures can be dropped from the Bin.
const FSH_BIN_DRAG = 'application/x-fsh-bin'
const FSM_LABELS = { input_video: 'Clip to continue or edit' }
const FSM_ROLE_WORDS = { ...CATALOG_ROLE_WORDS, input_video: 'Continue or edit' }
const FSM_UNITS = { image: 'pictures', video: 'clips', audio: 'sounds' }
const FSM_CLIP_NOTE = 'The take continues or edits this clip; total ≤ 30 s.'
const fsmLabel = (target, control) => FSM_LABELS[control.id] || catalogControlLabel(target, control)
// A clip's length to a hundredth (5.88 s, 6.58 s): a whole second reads a 141-frame take as 6 s, a 158-frame one as 7 s.
const fsmSecs = secs => (Number.isFinite(secs) && secs > 0 ? `${(Math.round(secs * 100) / 100).toFixed(2).replace(/\.?0+$/, '')} s` : '')
const fsmHasBin = event => dragTypes(event).includes(FSH_BIN_DRAG)
// A control layer dragged from Media (lane fs-ctrl, media/control/media-control.js) carries its file path.
const FSM_CONTROL_DRAG = 'application/x-fs-control'
const fsmHasControl = event => dragTypes(event).includes(FSM_CONTROL_DRAG)
const fsmKindOf = path => { const ext = extensionOf(path); return Object.keys(CATALOG_MEDIA_KINDS).find(kind => CATALOG_MEDIA_KINDS[kind].includes(ext)) || '' }

/** Length of a local clip or sound, read from its metadata (no decode). */
function useFshMediaLength(path, kind) {
  const [secs, setSecs] = useState(null)
  useEffect(() => {
    setSecs(null)
    if (!path || isUrl(path) || (kind !== 'audio' && kind !== 'video') || typeof document === 'undefined') return undefined
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video')
    let live = true
    el.preload = 'metadata'
    el.muted = true
    el.onloadedmetadata = () => { if (live && Number.isFinite(el.duration) && el.duration > 0) setSecs(el.duration) }
    el.onerror = () => {}
    el.src = mediaStreamUrl(path)
    return () => { live = false; el.onloadedmetadata = null; el.removeAttribute('src') }
  }, [path, kind])
  return secs
}

/** A scroll body with top / bottom fades that show only where content is cut. */
function FshFadeScroll({ className, testid, wrapClass, children }) {
  const ref = useRef(null)
  const [fade, setFade] = useState('')
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const next = [el.scrollTop > 2 ? 'top' : '', el.scrollTop + el.clientHeight < el.scrollHeight - 2 ? 'bottom' : ''].filter(Boolean).join(' ')
    setFade(prev => (prev === next ? prev : next))
  }, [])
  useLayoutEffect(measure)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])
  return jsxs('div', { className: cn('fsh-fs', wrapClass), 'data-fade': fade || undefined, children: [
    jsx('div', { ref, className, 'data-testid': testid, onScroll: measure, children }, 'b'),
    jsx('span', { className: 'fsh-fade is-top', 'aria-hidden': 'true' }, 't'),
    jsx('span', { className: 'fsh-fade is-bottom', 'aria-hidden': 'true' }, 'u')
  ] })
}

function FshMediaThumb({ path, kind, secs }) {
  const { state, src } = useThumbnail(kind === 'image' ? path : '')
  if (kind === 'image' && state === 'ready' && src) return jsx('img', { src, alt: '', draggable: false })
  return jsxs('span', { className: 'fsm-glyph', children: [
    jsx(FwIcon, { name: kind === 'video' ? 'film' : kind === 'audio' ? 'wave' : 'image' }, 'i'),
    kind === 'video' && secs ? jsx('span', { children: fsmSecs(secs) }, 's') : null
  ] })
}

/** One placed file: thumbnail (or a line for clip / sound), ✕, and the ⋯ menu. */
function FshMediaItem({ wb, target, control, path, index, items, variant, number, menu, setMenu, openPaths }) {
  const id = control.id
  const label = fsmLabel(target, control)
  const max = catalogMediaMax(control)
  const name = basename(path)
  const secs = useFshMediaLength(control.kind === 'image' ? '' : path, control.kind)
  const roles = catalogMediaControls(target).filter(other => other.kind === control.kind)
  const key = id + '|' + index
  const open = Boolean(menu && menu.key === key)
  const menuRef = useRef(null)
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!open || !el) return
    el.style.left = '0px'; el.style.top = '0px'
    const origin = el.getBoundingClientRect()
    const anchor = menu.rect
    const x = Math.max(4, Math.min(anchor.right - origin.width, window.innerWidth - origin.width - 4))
    const y = anchor.bottom + 4 + origin.height > window.innerHeight - 4 ? Math.max(4, anchor.top - 4 - origin.height) : anchor.bottom + 4
    el.style.left = Math.round(x - origin.left) + 'px'
    el.style.top = Math.round(y - origin.top) + 'px'
    const first = el.querySelector('button:not(:disabled)')
    if (first) first.focus({ preventScroll: true })
  }, [open, menu])
  const setList = list => wb.setCatalogMedia(id, list)
  const move = delta => {
    const next = [...items]
    const to = index + delta
    if (to < 0 || to >= next.length) return
    ;[next[index], next[to]] = [next[to], next[index]]
    setList(next)
  }
  const act = run => () => { setMenu(null); run() }
  const remove = () => setList(items.filter((_, at) => at !== index))
  const mi = (testid, text, run, extra = {}) => jsx('button', { type: 'button', role: 'menuitem', className: cn('fsm-mi', extra.danger && 'is-danger'), 'data-testid': testid, disabled: extra.disabled, onClick: act(run), children: text }, testid || text)
  const entries = [
    max > 1 ? mi('fsh-slot-up', 'Move earlier', () => move(-1), { disabled: index === 0 }) : null,
    max > 1 ? mi('fsh-slot-down', 'Move later', () => move(1), { disabled: index === items.length - 1 }) : null,
    roles.length > 1
      ? jsxs('div', { className: 'fsm-roles', role: 'group', 'aria-label': 'Use as', 'data-testid': 'fsh-slot-role', children: [
          jsx('span', { className: 'fsm-mh', children: 'Use as' }, 'h'),
          ...roles.map(role => jsx('button', { type: 'button', role: 'menuitemradio', 'aria-checked': role.id === id, className: 'fsm-mi', 'data-role': role.id,
            onClick: act(() => { if (role.id !== id) wb.moveCatalogMedia(id, index, role.id) }), children: FSM_ROLE_WORDS[role.id] || fsmLabel(target, role) }, role.id))
        ] }, 'roles')
      : null,
    max === 1 ? mi('fsh-slot-replace', 'Replace…', () => void wb.pickCatalogMedia(id)) : null,
    mi('fsh-slot-bypath', 'Path or link…', () => openPaths(id)),
    mi('fsh-slot-drop', 'Remove', remove, { danger: true })
  ]
  const lineText = variant === 'line'
    ? [jsx('span', { className: 'fsm-ln', children: name }, 'n'), fsmSecs(secs) ? jsx('span', { className: 'fsm-len', children: fsmSecs(secs) }, 'l') : null]
    : [jsx('div', { className: 'fsm-pic', children: jsx(FshMediaThumb, { path, kind: control.kind, secs }) }, 'p'),
        number ? jsx('span', { className: 'fsm-n', 'aria-hidden': 'true', children: String(number) }, 'n') : null]
  return jsxs('div', {
    className: cn('fsm-item', 'is-' + variant, control.kind === 'video' && 'is-clip'), role: 'group', 'aria-label': `${label}: ${name}`,
    'data-testid': 'fsh-slot-item', 'data-path': path, title: path,
    children: [
      ...lineText,
      // F3b M-A: a reference tile has ONE button (⋯ with Remove and the role);
      // frames and lines keep their direct ✕.
      variant === 'tile' ? null : jsx('button', { type: 'button', className: 'fsm-x', 'data-testid': 'fsh-slot-remove', title: `Remove ${name}`, 'aria-label': `Remove ${name} from ${label}`, onClick: remove, children: '✕' }, 'x'),
      jsx('button', { type: 'button', className: 'fsm-more', 'data-testid': 'fsh-slot-menu', 'aria-haspopup': 'menu', 'aria-expanded': open, title: 'More for this file', 'aria-label': `More for ${name}`,
        onClick: event => setMenu(open ? null : { key, rect: event.currentTarget.getBoundingClientRect() }), children: '⋯' }, 'm'),
      jsx('div', { ref: menuRef, className: 'fsm-menu', role: 'menu', 'aria-label': `${name}`, hidden: !open, children: entries.filter(Boolean) }, 'menu')
    ]
  })
}

/** "Paths…": paste a local path or an https:// link for one kind of file. */
function FshPathRow({ wb, target, control, disabled }) {
  const [typed, setTyped] = useState('')
  const label = fsmLabel(target, control)
  const add = () => { const value = typed.trim(); if (!value) return; void wb.placeCatalogMedia(control.id, [value]); setTyped('') }
  return jsxs('div', { className: 'fsm-path', children: [
    jsx('input', { type: 'text', 'data-testid': 'fsh-slot-path', 'aria-label': `Paste a path or link for ${label}`, placeholder: `${label}: path or link`, spellCheck: false, value: typed, disabled,
      onChange: event => setTyped(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); add() } } }, 'i'),
    typed.trim() ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fsm-use', 'data-testid': 'fsh-slot-path-add', onClick: add, children: 'Use' }, 'u') : null
  ] })
}

function FshMediaSlots({ wb, target, providerLabel, ownerScope, takeOf = null }) {
  const controls = catalogMediaControls(target)
  const [menu, setMenu] = useState(null)
  const [paths, setPaths] = useState(false)
  const [busy, setBusy] = useState('')
  const [over, setOver] = useState('')
  const rootRef = useRef(null)
  useEffect(() => {
    if (!menu) return undefined
    const inside = node => node && node.closest && (node.closest('.fsm-menu') || node.closest('.fsm-more'))
    const down = event => { if (!inside(event.target)) setMenu(null) }
    const key = event => {
      if (event.key !== 'Escape') return
      event.preventDefault(); event.stopPropagation()
      setMenu(null)
      const root = rootRef.current
      const button = root && root.querySelector('.fsm-more[aria-expanded="true"]')
      if (button) button.focus()
    }
    const wheel = event => { if (!(event.target && event.target.closest && event.target.closest('.fsm-menu'))) setMenu(null) }
    const resize = () => setMenu(null)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('wheel', wheel, { capture: true, passive: true })
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('wheel', wheel, { capture: true })
      window.removeEventListener('resize', resize)
    }
  }, [menu])
  if (!controls.length) return null
  const media = id => (Array.isArray(wb.catalogMedia[id]) ? wb.catalogMedia[id] : []).filter(Boolean)
  const openPaths = id => {
    setPaths(true)
    setTimeout(() => {
      const el = rootRef.current && rootRef.current.querySelector(`[data-slot-id="${id}"] [data-testid="fsh-slot-path"]`)
      if (el) { el.scrollIntoView({ block: 'nearest' }); el.focus() }
    }, 0)
  }
  const fromBin = async (control, data) => {
    if (!data || data.kind !== 'image' || !MEDIA_IMAGE_JOB_RE.test(String(data.id || ''))) { wb.note('Only pictures can be dragged from the Bin for now. Add clips with + or Paths.', 'warn'); return }
    if (!control || control.kind !== 'image') { wb.note('Not a picture slot.', 'warn'); return }
    if (!ownerScope || busy) return
    setBusy(control.id)
    try {
      const staged = await stageOpeningFrame(ownerScope, data.id)
      if (staged.error) { wb.note(staged.error, 'warn'); return }
      await wb.placeCatalogMedia(control.id, [staged.path], { label: data.label || '' })
    } finally {
      setBusy('')
    }
  }
  const dropProps = (zone, choose) => ({
    onDragOver: event => {
      if (!dropHasMedia(event) && !fsmHasBin(event) && !fsmHasControl(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      if (over !== zone) setOver(zone)
    },
    onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver('') },
    onDrop: event => {
      event.preventDefault()
      setOver('')
      if (fsmHasControl(event)) {
        let data = null
        try { data = JSON.parse(event.dataTransfer.getData(FSM_CONTROL_DRAG) || 'null') } catch { data = null }
        const control = data && typeof data.path === 'string' && data.path ? choose('video') : null
        if (!control) { wb.note('A layer clip goes into the Motion guide.', 'warn'); return }
        void wb.placeCatalogMedia(control.id, [data.path], { label: data.label || '' })
        return
      }
      if (fsmHasBin(event)) {
        let data = null
        try { data = JSON.parse(event.dataTransfer.getData(FSH_BIN_DRAG) || 'null') } catch { data = null }
        void fromBin(data ? choose(data.kind) : null, data)
        return
      }
      const dropped = pathsFromDrop(event)
      if (!dropped.length) {
        // A picture from outside Hermes comes in by its bytes (imported, then staged for Video); sounds and clips cannot.
        const pictures = droppedPictures(event)
        const slot = pictures.length ? choose('image') : null
        if (!pictures.length || !slot) { wb.note(droppedFiles(event).length ? DROP_NO_PATH : 'No readable file in the drop', 'warn'); return }
        if (busy) return
        setBusy(slot.id)
        void stageDroppedPictures(catalogMediaMax(slot) > 1 ? pictures : pictures.slice(0, 1), ownerScope || undefined)
          .then(({ paths, labels, error }) => (paths.length ? wb.placeCatalogMedia(slot.id, paths, { label: labels[paths[0]] || '' }) : wb.note(error || 'No readable file in the drop', 'warn')))
          .finally(() => setBusy(''))
        return
      }
      const control = choose(fsmKindOf(dropped[0]))
      if (!control) { wb.note(`${basename(dropped[0])} does not fit here.`, 'warn'); return }
      void wb.placeCatalogMedia(control.id, catalogMediaMax(control) > 1 ? dropped : dropped.slice(0, 1))
    }
  })
  const slotAttrs = (control, items) => ({ 'data-testid': 'fsh-slot', 'data-slot-id': control.id, 'data-count': items.length, 'data-max': catalogMediaMax(control) })
  const itemProps = { wb, target, menu, setMenu, openPaths }
  const pathRow = (control, full) => (paths ? jsx(FshPathRow, { wb, target, control, disabled: full }, 'path') : null)

  const frames = controls.filter(control => (control.id === 'first_frame' || control.id === 'last_frame') && catalogMediaMax(control) === 1)
  const many = controls.filter(control => catalogMediaMax(control) > 1)
  const lines = controls.filter(control => !frames.includes(control) && !many.includes(control))

  const pair = frames.length
    ? jsxs('div', { className: 'fsm-pair', children: frames.flatMap((control, at) => {
        const items = media(control.id)
        const side = at === 0 ? 'fsm-a' : 'fsm-b'
        const label = fsmLabel(target, control)
        const cell = items.length
          ? jsx(FshMediaItem, { ...itemProps, control, path: items[0], index: 0, items, variant: 'frame' }, 'it')
          : jsxs(MediaSlotTile, { type: 'button', className: 'fsm-empty', 'data-testid': 'fsh-slot-add', title: `Choose a picture for ${label}`, 'aria-label': `Choose a picture for ${label}`, onClick: () => void wb.pickCatalogMedia(control.id), children: [
              jsx(FwIcon, { name: 'plus' }, 'i'),
              jsx('span', { children: busy === control.id ? 'Preparing…' : CATALOG_KIND_HINTS[control.kind] || '' }, 't')
            ] }, 'add')
        return [
          at === 1 ? jsx('span', { className: 'fsm-arrow', 'aria-hidden': 'true', children: jsx(FwIcon, { name: 'arrow' }) }, 'arrow') : null,
          jsxs('div', { className: 'fsm-frame', ...slotAttrs(control, items), ...dropProps(control.id, () => control), children: [
            jsx('span', { className: cn('fsh-slot-name fsm-nm', side), children: label }, 'n'),
            jsx('div', { className: cn('fsm-cell', side, over === control.id && 'is-over'), children: cell }, 'c'),
            paths ? jsx('div', { className: 'fsm-pathcell', children: pathRow(control, false) }, 'p') : null
          ] }, control.id)
        ]
      }).filter(Boolean) }, 'pair')
    : null

  // References: both many-file slots share ONE row. Each slot element is
  // display:contents, so its count joins the head line (order 1) and its
  // tiles join the tile line (order 3) of the shared flex row.
  let number = 0
  const refs = many.length
    ? jsxs('div', { className: cn('fsm-refs', over === 'refs' && 'is-over'), ...dropProps('refs', kind => many.find(control => control.kind === kind) || null), children: [
        jsx('span', { className: 'fsm-rl', children: many.length > 1 || many[0].kind === 'image' ? 'References' : fsmLabel(target, many[0]) }, 'l'),
        jsx('span', { className: 'fsm-break', 'aria-hidden': 'true' }, 'br'),
        ...many.map(control => {
          const items = media(control.id)
          const max = catalogMediaMax(control)
          const full = items.length >= max
          const label = fsmLabel(target, control)
          const unit = FSM_UNITS[control.kind] || 'files'
          return jsxs('div', { className: 'fsm-group', ...slotAttrs(control, items), children: [
            jsx('span', { className: 'fsh-slot-name', hidden: true, children: label }, 'n'),
            jsx('span', { className: 'fsm-count', 'data-testid': 'fsh-slot-count', title: label, children: `${items.length} of ${max} ${unit}` }, 'c'),
            ...items.map((path, index) => jsx(FshMediaItem, { ...itemProps, control, path, index, items, variant: 'tile', number: control.kind === 'image' ? ++number : 0 }, path + '|' + index)),
            jsxs(MediaSlotTile, { type: 'button', className: 'fsm-addt', 'data-testid': 'fsh-slot-add', disabled: full,
              title: full ? `${label} hold at most ${max}` : `Add ${unit} (${CATALOG_KIND_HINTS[control.kind] || ''})`, 'aria-label': `Add ${unit} to ${label}`, onClick: () => void wb.pickCatalogMedia(control.id), children: [
                jsx(FwIcon, { name: 'plus' }, 'p'),
                control.kind !== 'image' ? jsx(FwIcon, { name: control.kind === 'video' ? 'film' : 'wave' }, 'k') : null
              ] }, 'add'),
            pathRow(control, full)
          ] }, control.id)
        })
      ] }, 'refs')
    : null

  const rows = lines.map(control => {
    const items = media(control.id)
    const label = fsmLabel(target, control)
    const item = items.length ? jsx(FshMediaItem, { ...itemProps, control, path: items[0], index: 0, items, variant: 'line' }, 'it') : null
    if (control.kind === 'video') {
      // Lane p7-vid (VID-096): a take of this page in the slot shows as that take (poster + name); a required slot
      // carries no "optional".
      const take = items.length && takeOf ? takeOf(items[0]) : null
      return jsxs('div', { className: 'fsm-clip', ...slotAttrs(control, items), ...dropProps(control.id, () => control), children: [
        jsxs('div', { className: 'fsm-rh', children: [jsx('span', { className: 'fsh-slot-name fsm-rl', children: label }, 'n'), control.required ? null : jsx('span', { className: 'fsm-opt', children: 'optional' }, 'o')] }, 'h'),
        take ? jsxs('div', { className: 'fsm-take', 'data-testid': 'fsh-slot-take', 'data-job-id': take.id, title: items[0], children: [
          jsx('div', { className: 'fsm-take-pic', style: take.aspect ? { aspectRatio: take.aspect } : undefined, children: jsx('video', { src: mediaStreamUrl(items[0]) + '#t=0.02', preload: 'metadata', muted: true, playsInline: true, 'aria-hidden': 'true', tabIndex: -1, 'data-testid': 'fsh-slot-take-poster' }) }, 'p'),
          jsx('span', { className: 'fsm-take-name', 'data-testid': 'fsh-slot-take-name', children: take.label }, 'n')
        ] }, 'take') : null,
        take ? null : item || jsxs(MediaSlotTile, { type: 'button', className: cn('fsm-drop', over === control.id && 'is-over'), 'data-testid': 'fsh-slot-add', title: `Choose a clip for ${label} · click or drop an MP4`, 'aria-label': `Choose a clip for ${label}`, onClick: () => void wb.pickCatalogMedia(control.id), children: [
          jsx(FwIcon, { name: 'plus' }, 'i'),
          jsx('span', { children: control.id === 'input_video' ? FSM_CLIP_NOTE : 'MP4' }, 't')
        ] }, 'add'),
        // Lane p8-vid (VID-105) / p9-vid (VID-115, decision 4): no slot renders its registry note; the slot's action
        // says what it does in its tooltip (action + trigger).
        pathRow(control, false)
      ] }, control.id)
    }
    return jsxs('div', { className: cn('fsm-line', over === control.id && 'is-over'), ...slotAttrs(control, items), ...dropProps(control.id, () => control), children: [
      jsx(FwIcon, { name: control.kind === 'audio' ? 'wave' : 'image' }, 'i'),
      jsx('span', { className: 'fsh-slot-name', children: label }, 'n'),
      item || jsx('span', { className: 'fsm-hint', children: CATALOG_KIND_HINTS[control.kind] || '' }, 'h'),
      item ? null : jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fsm-add', 'data-testid': 'fsh-slot-add', title: `Choose a file for ${label}`, onClick: () => void wb.pickCatalogMedia(control.id), children: 'Add…' }, 'a'),
      pathRow(control, false)
    ] }, control.id)
  })

  return jsxs('section', { ref: rootRef, className: 'fw-sec fsh-media', 'data-blk': 'media', 'data-testid': 'fsh-media', children: [
    jsxs('div', { className: 'fw-sec-h is-fixed', children: [
      jsx(FwIcon, { name: 'image', className: 'fw-sec-ic' }, 'i'),
      jsx('span', { className: 'fw-sec-t', children: 'Pictures and clips' }, 't'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fsm-paths', 'data-testid': 'fsh-paths', 'aria-pressed': paths, title: paths ? 'Hide the path fields' : 'Add a file by its path or an https:// link', onClick: () => setPaths(!paths), children: 'Paths…' }, 'p')
    ] }, 'h'),
    jsx(FshFadeScroll, { className: 'fw-sec-b fsm-body', testid: 'fsh-slots', wrapClass: 'fsm-fs', children: [
      providerDescriptor(wb.selectedProviderId).location === 'cloud'
        ? jsxs('p', { className: 'fsh-privacy fsm-up', 'data-testid': 'fsh-privacy', children: [jsx(FwIcon, { name: 'cloud' }, 'i'), `Uploaded to ${providerLabel} for each take`] }, 'pv')
        : null,
      busy ? jsx('p', { className: 'fsm-busy', role: 'status', children: 'Preparing the picture…' }, 'busy') : null,
      pair,
      refs,
      ...rows
    ] }, 'body')
  ] })
}

export { FSH_BIN_DRAG, FSM_CLIP_NOTE, FSM_LABELS, FSM_ROLE_WORDS, FSM_UNITS, FshFadeScroll, FshMediaItem, FshMediaSlots, FshMediaThumb, FshPathRow, fsmHasBin, fsmKindOf, fsmLabel, fsmSecs, useFshMediaLength };
