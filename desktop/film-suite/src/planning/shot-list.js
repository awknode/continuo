// The shot list beside the script (Write view; board E21 panel 1, planning board round 2 panel 1, lane w20-plan item 3).
// Moved out of script-write.js (lane w20-plan; the module stays under 800 lines). Each Shot line of the page has an entry
// beside the page at its height: the shot's primary picture (the shot record's first picture, else the old Media mark
// shot:<id>), the number <scene>.<n> and the size code from the shot record. Nothing else (board panel 1). A shot
// without a picture is a calm solid tile (never dashed); + Frame stays on it (opens Image Create).
import { useLayoutEffect, useRef, useState } from "../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { FilmSuiteThumb } from "../media/feed/normalize-media-item.js";
import { requestPage } from "../page/page-request.js";
import { codeWord } from "./shot-vocab.js";
import { primaryPicture, shotOf } from "./shot-plan-store.js";

const SHOT_MIN_W = 120 // below this much room beside the page the entries sit compact at its right edge

/** Media opens on that picture (one page request: the library, that item selected), its tile focused; found from our page root `.fsp` (catalog rule 8, w20-cat). */
async function openInMedia(itemId, from) {
  const page = from && from.closest ? from.closest('.fsp') : null; requestPage('media', { id: itemId })
  for (let i = 0; i < 40 && page; i++) {
    const tile = page.querySelector(`.fsp-library [data-testid="media-tile"][data-id="${itemId}"]`)
    if (tile && tile.classList.contains('is-selected')) { tile.focus(); return true }
    await new Promise(r => setTimeout(r, 50))
  }
  return false
}

function ShotMargin({ editor, data, items, ownerScope, tick, onFrame, plan = null, fallback = null }) {
  const ref = useRef(null)
  const [box, setBox] = useState(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !editor) { setBox(null); return }
    const view = editor.view
    const m = el.getBoundingClientRect(), c = view.contentDOM.getBoundingClientRect()
    const room = m.right - c.right - 16
    // <scene number>.<n> from the page as it is now (display only; the editor's own writes do not re-read the script).
    const sceneNumbers = (data.derived && data.derived.numbers) || {}
    const counter = new Map()
    const numberOf = s => { const k = (counter.get(s.scene) || 0) + 1; counter.set(s.scene, k); const sn = sceneNumbers[s.scene]; return sn ? `${sn}.${k}` : String(k) }
    const compact = room < SHOT_MIN_W
    // Narrow: a 28 px entry flush right (in the page's right margin, the text block stays clear).
    const width = compact ? 28 : Math.min(96, room - 8) // 96 px: a 16:9 frame (54 px) leaves a gap between shots two lines apart // wide: 12 px from the page and from the margin's edge
    // w35-ui GEM-208: narrow, the badge keeps a gutter: never left of the text column's right edge (the sheet's inner
    // padding is the gutter), so a long action line can never run under it.
    const cs = getComputedStyle(view.contentDOM), textRight = c.right - parseFloat(cs.paddingRight || '0') - m.left
    const left = compact ? Math.max(textRight + 2, m.width - width - 4) : c.right - m.left + 12 // narrow: 4 px off the window edge
    // At the top of the line's text (not of its space-before padding); lines outside the viewport by their block.
    const topOf = s => { const at = view.coordsAtPos(view.state.doc.line(s.line).from); return at ? at.top : view.documentTop + s.top }
    const rows = editor.shots().map(s => ({ ...s, y: Math.round(topOf(s) - m.top), number: numberOf(s) })).filter(s => s.id)
    setBox({ rows, left: Math.round(left), width: Math.round(width), compact, height: m.height })
  }, [editor, tick, data])
  const rows = box ? box.rows.filter(r => r.y > -120 && r.y < box.height) : []
  return jsx('div', { ref, className: cn('fss2-shots', box && box.compact && 'is-compact'), 'data-testid': 'script-shots', 'aria-label': 'Shots', children: rows.map(row => {
    const pic = primaryPicture(plan, items, row.id, fallback)
    const size = codeWord('size', shotOf(plan, row.id).details.size)
    const label = `Shot ${row.number}${size ? ' · ' + size : ''} · ${row.text}`
    const style = { top: row.y, left: box.left, width: box.width }
    const sizeTag = size ? jsx('span', { className: 'fss2-shot-size', 'data-testid': 'script-shot-size', children: size }, 's') : null
    if (pic) return jsxs('button', { type: 'button', className: 'fss2-shot fw-b', style, 'data-testid': 'script-shot', 'data-shot': row.id, 'data-picture': pic.id, 'data-size': size || undefined, title: `${label} · open the picture in Media`, onClick: event => void openInMedia(pic.id, event.currentTarget), children: [
      jsx('span', { className: 'fss2-shot-frame', children: jsx(FilmSuiteThumb, { ownerScope, item: pic, className: 'fss2-shot-img' }) }, 'f'),
      jsx('span', { className: 'fss2-shot-num', children: row.number }, 'n'),
      sizeTag
    ] }, row.id)
    return jsxs('div', { className: 'fss2-shot is-empty', style, 'data-testid': 'script-shot', 'data-shot': row.id, 'data-size': size || undefined, title: label, children: [
      // Same place and shape as a picture: a calm solid tile (planning board round 2: never dashed); + makes one in Image.
      onFrame ? jsx('button', { type: 'button', className: 'fss2-shot-frame fss2-frame fw-b', 'data-testid': 'script-shot-frame', 'aria-label': `Frame for shot ${row.number}`, title: `Frame for shot ${row.number} · opens Image Create`, onClick: () => onFrame(row), children: jsx('span', { className: 'fss2-plus', 'aria-hidden': 'true', children: '+' }) }, 'b')
        : jsx('span', { className: 'fss2-shot-frame', 'aria-hidden': 'true' }, 'b'),
      jsx('span', { className: 'fss2-shot-num', children: row.number }, 'n'),
      sizeTag
    ] }, row.id)
  }) })
}

export { ShotMargin, openInMedia }
