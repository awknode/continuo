// w36-media (handwriting 22): human times for Media, the column's day words plus the clock time where it helps:
// "Today 14:02", "Yesterday 09:10", "Nov 6", "Nov 6, 2025". Never "178 minutes ago".
import { dayLabel } from "./day-label.js";

export function humanWhen(ms, now) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const day = dayLabel(ms, now)
  if (day !== 'Today' && day !== 'Yesterday') return day
  const d = new Date(ms)
  return `${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// A length as Lightroom and Resolve badge it: m:ss (0:04, 1:32), h:mm:ss over an hour.
export function clockText(seconds) {
  const t = Math.max(0, Math.round(Number(seconds) || 0))
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`
}

// A folder file's type line: "Video · MP4", "Picture · PNG", "Sound · MP3" (the same grammar as a result's).
export function fileTileLine(file) {
  const word = file.kind === 'video' ? 'Video' : file.kind === 'audio' ? 'Sound' : 'Picture'
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(String(file.label || file.path || ''))
  return ext ? `${word} · ${ext[1].toUpperCase()}` : word
}
