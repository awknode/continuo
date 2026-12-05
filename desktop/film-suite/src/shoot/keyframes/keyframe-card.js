// One keyframe on the track (R-12, owner mockup vorlage/soll/shoot-*.png): its
// picture at x = frame, shaped like the take's frame and cover-cropped when the
// model crops (or the row is set to Crop), the derived role and the frame on a
// caption bar. Pure view: the editor owns state, drag and keys.
import { FwIcon } from "../../shared/ui/icons.js";
import { useThumbnail } from "../../shared/ui/thumbnails/media-stream-url.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

/** Picture box of the track: 72 px tall, width from the take's ratio. A
 *  caption that would not fit on a narrow (portrait) picture sits under it. */
const KF_PIC_H = 72
const KF_CAP_MIN = 104
function kfGeometry(ratio) {
  const picW = Math.round(KF_PIC_H * (ratio > 0 ? ratio : 16 / 9)) + 2 // + the 1 px border on each side
  const below = picW < KF_CAP_MIN
  const cardW = Math.max(picW, below ? KF_CAP_MIN : 0)
  return { picW, below, cardW }
}

/** `place` is kfPlace's answer: the card's left edge and the clip end holding it. */
function KeyframeCard({ row, place, geo, caption, label, title, selected, bad, cover, over, handlers, badge = null }) {
  const source = String(row.source || '').trim()
  const { state, src } = useThumbnail(source)
  // w35-ui item 8: a crowded lane narrows the card (place.width < cardW); the picture narrows with it (never wider).
  const cardW = Number.isFinite(place.width) ? place.width : geo.cardW
  const narrow = cardW < geo.cardW
  const pic = jsx('span', {
    className: cn('fsh-kf-pic', !source && 'is-empty'),
    style: { width: `${Math.min(geo.picW, cardW)}px` },
    children: state === 'ready' && src
      ? jsx('img', { src, alt: '', draggable: false, style: { objectFit: cover ? 'cover' : 'contain' } })
      : jsx(FwIcon, { name: source ? 'image' : 'plus' })
  }, 'pic')
  const cap = jsx('span', { className: 'fsh-kf-cap', 'data-testid': 'fsh-kf-cap', children: caption }, 'cap')
  // Lane w9-chain-ui: a mark's picture state (Stale with its why, or Refined) on the picture's top edge.
  const flag = badge ? jsx('span', { className: cn('fsh-kf-badge', badge.tone === 'ok' ? 'is-ok' : 'is-stale'), 'data-testid': 'fsh-kf-badge', title: badge.title, children: badge.text }, 'b') : null
  return jsx('button', {
    type: 'button',
    className: cn('fsh-kf-card fw-b', bad && 'is-bad', over && 'is-over', place.edge && `is-${place.edge}`, narrow && 'is-narrow'),
    'data-testid': 'fsh-kf-marker',
    'data-frame': Number(row.frame) || 0,
    'data-source': source,
    'aria-label': label,
    'aria-pressed': selected,
    title,
    'data-edge': place.edge || undefined,
    style: { left: `${place.left}px`, width: `${cardW}px` },
    ...handlers,
    children: geo.below
      ? [jsx('span', { className: 'fsh-kf-picwrap', children: [pic, flag] }, 'w'), cap]
      : jsxs('span', { className: 'fsh-kf-picwrap', children: [pic, flag, cap] })
  })
}

export { KF_PIC_H, KeyframeCard, kfGeometry };
