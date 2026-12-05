// A file name cut in the middle (lane w36-media, GEM-232 "names cut at the front"; approval 1): the end (take, date,
// extension: "_20261109_102315.mp4") stays whole, as Finder, Resolve's Media Pool and Premiere's Project panel cut
// long clip names. When names in the same view end alike (two exports of one day), the segment that tells them apart
// is kept whole too ("…_video_free_1_20261109_102315.mp4" / "…_deliver_free_1_…"), and only the shared start gives
// way. The whole name is the tooltip. Same rule as the Jobs row's JobName.
import { jsx } from "react/jsx-runtime";

// The end kept whole: the extension plus the last 15 characters before it (a whole date_time stamp, a take number).
const MEDIA_NAME_TAIL = 15

function nameSplit(name) {
  const text = String(name || '')
  const dot = text.lastIndexOf('.')
  const ext = dot > 0 && text.length - dot <= 6 ? text.length - dot : 0
  // A title without an extension (a take named by its prompt) is cut at its end like any sentence.
  if (!ext) return [text, '']
  const cut = Math.max(0, text.length - ext - MEDIA_NAME_TAIL)
  return [text.slice(0, cut), text.slice(cut)]
}

/** The part of `name`'s head that differs from every other name in `names` with the same end, widened to whole
 *  segments (at _ - . and space); '' when no other name ends alike. */
function nameKey(name, names) {
  const text = String(name || '')
  const [head, tail] = nameSplit(text)
  if (!tail) return ''
  const twins = (names || []).map(String).filter(other => other !== text && nameSplit(other)[1] === tail).map(other => nameSplit(other)[0])
  if (!twins.length) return ''
  let from = head.length, to = 0
  for (const h of twins) {
    let i = 0
    while (i < head.length && i < h.length && head[i] === h[i]) i++
    let j = 0
    while (j < head.length - i && j < h.length - i && head[head.length - 1 - j] === h[h.length - 1 - j]) j++
    from = Math.min(from, i)
    to = Math.max(to, head.length - j)
  }
  if (from >= to) return ''
  while (from > 0 && !/[_\-. ]/.test(head[from - 1])) from--
  while (to < head.length && !/[_\-. ]/.test(head[to])) to++
  return head.slice(from, to)
}

function MediaName({ name, className = 'fsp-m-name', testid, title, names = null }) {
  const [head, tail] = nameSplit(name)
  const key = names ? nameKey(name, names) : ''
  const at = key ? head.indexOf(key) : -1
  // head (shared start, gives way first) · key (what differs, whole) · mid (shared rest, gives way next) · tail (whole)
  const parts = at > -1 ? [['head', head.slice(0, at)], ['key', key], ['mid', head.slice(at + key.length)], ['tail', tail]] : [['head', head], ['tail', tail]]
  return jsx('span', { className: className + ' fml-name', 'data-testid': testid, 'data-user-text': '1', title: title || name, children: parts.map(([part, text]) => part === 'head' || part === 'mid'
    ? jsx('span', { className: part === 'head' ? 'fml-name-a' : 'fml-name-m', 'data-part': part, children: text }, part)
    // The key and the end: where even they are wider than the tile they are cut from the left (rtl box around an ltr isolate).
    : jsx('span', { className: part === 'key' ? 'fml-name-k' : 'fml-name-b', 'data-part': part, dir: 'rtl', children: jsx('bdi', { dir: 'ltr', children: text }) }, part)) })
}

// The shared start and the shared middle give way (the start first); the key and the end stay whole.
const MEDIA_NAME_CSS = `
.fml-name{display:flex!important;min-width:0;max-width:100%;overflow:hidden;white-space:nowrap}
.fml-name-a{flex:0 1000 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fml-name-m{flex:0 100 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fml-name-k{flex:0 0 auto;max-width:100%;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fml-name-b{flex:0 0 auto;max-width:100%;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
`

export { MEDIA_NAME_CSS, MEDIA_NAME_TAIL, MediaName, nameKey, nameSplit };
