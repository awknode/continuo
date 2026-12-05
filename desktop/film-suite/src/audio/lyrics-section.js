// Lane w24-rest AUD-066: the song's lyrics in the Audio inspector, the text the Words lane is aligned to.
// A song without lyrics shows the recognizer's draft (source transcription_draft, written by the song map); the artist
// corrects a line here (Hermes the same text with continuo_music_interpretation_write): the text becomes the artist's
// (source artist) and the song map aligns it again (words only), so the Words lane shows the corrected words on time.
// Reference: Logic / Premiere transcripts: a draft in an editable text, corrected in place. No prose: the section value
// is the state (Draft · n lines / n lines), the field is the text.
import { atom } from "@hermes/plugin-sdk";
import { sha256Bytes } from "../image/selection/sel-history-max.js";
import { useEffect, useState } from "../shared/util/react.js";
import { jsx } from "react/jsx-runtime";

// A tick the song map rows follow: a stored lyrics correction starts the words alignment once (bumped by the page
// after the save that carries it has been stored, lyricsSaved()).
const $lyricsAligned = atom(0)
let lyricsPending = false
const lyricsSaved = () => { if (lyricsPending) { lyricsPending = false; $lyricsAligned.set(($lyricsAligned.get() || 0) + 1) } }

const lyricLines = text => String(text || '').split('\n').filter(l => l.trim()).length

function lyricsValue(lyrics) {
  if (!lyrics || !String(lyrics.original_text || '').trim()) return 'none'
  const n = lyricLines(lyrics.original_text)
  return `${lyrics.source === 'transcription_draft' ? 'Draft · ' : ''}${n} ${n === 1 ? 'line' : 'lines'}`
}

// The body with corrected lyrics: the artist's text from now on (the draft's language kept).
function lyricsEditBody(body, text) {
  const clean = String(text || '').replace(/\r\n?/g, '\n')
  const old = (body && body.lyrics) || null
  const lyrics = clean.trim() ? { original_text: clean, language: old ? old.language : null, source: 'artist',
    text_sha256: sha256Bytes(new TextEncoder().encode(clean)), lines: [], words: [] } : null
  return { ...body, lyrics }
}

function LyricsField({ body, onEdit }) {
  const stored = (body && body.lyrics && body.lyrics.original_text) || ''
  const [text, setText] = useState(stored)
  useEffect(() => { setText(stored) }, [stored])
  const commit = () => {
    if (text === stored || typeof onEdit !== 'function') return
    if (onEdit(lyricsEditBody(body, text))) lyricsPending = true
  }
  return jsx('textarea', { className: 'fw-input aei-lyrics', 'data-testid': 'aud-lyrics', 'data-source': (body && body.lyrics && body.lyrics.source) || 'none',
    'aria-label': 'Lyrics', rows: Math.min(14, Math.max(4, lyricLines(text) + 1)), value: text, spellCheck: false,
    onChange: e => setText(e.target.value), onBlur: commit,
    onKeyDown: e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit() } } })
}

const LYRICS_CSS = `.aei .aei-lyrics{width:100%;box-sizing:border-box;resize:vertical;font:inherit;line-height:var(--fw-lh);padding:4px 8px;white-space:pre-wrap}`

export { $lyricsAligned, LYRICS_CSS, LyricsField, lyricsEditBody, lyricsSaved, lyricsValue }
