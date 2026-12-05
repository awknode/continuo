// Audio page, Edit header (lane w3-audio, boards E15 ① and E18): the open file and its facts beside Create | Edit.
// Before an analysis only what the file itself says ("1:32 · 48 kHz · stereo", read once through /media/probe, the
// same route Media uses); after it the analysis' facts ("1:32 · 120 BPM · 4/4 · A minor"). No bars or beats are
// claimed before Analyse.
import { rest } from "../shared/api/runtime.js";
import { useEffect, useState } from "../shared/util/react.js";
import { basename } from "../shared/util/paths/is-url.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../project/context/request-context.js";
import { musicKeyFact } from "../music/pro/music-layers.js";

const clockShort = s => { const v = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` }
const rateText = r => (Number(r) > 0 ? `${Number((Number(r) / 1000).toFixed(1))} kHz` : '')
const channelText = c => (Number(c) === 1 ? 'mono' : Number(c) === 2 ? 'stereo' : Number(c) > 2 ? `${c} ch` : '')

/** The facts line of the open file: file facts before an analysis, tempo / meter / key after it. */
function audioFileFacts({ seconds, probe, analysis, bpm: own = null }) {
  return audioFileFactParts({ seconds, probe, analysis, bpm: own }).map(part => part.text).join(' · ')
}

// p12-audb (AUD-019; charter audio maintainer decision 1): the header is the ONE place the tempo and
// the key are read on the Audio page, so each is its own span: the tempo names whose it is and how sure (title), the
// key keeps its low-confidence state (dimmer, "unsure", data-sure) that the toolbar used to carry.
// p13-aud item 3 (AUD-061; Serato/rekordbox show the BPM with a low-confidence mark, never a word without a number;
// charter audio maintainer decision 1): a detected tempo that is not sure reads "120? BPM";
// the key carries no trailing word (dimmer colour + its title say unsure).
function audioFileFactParts({ seconds, probe, analysis, bpm: own = null, trust = null, beatsPerBar = null }) {
  const parts = [seconds > 0 ? { id: 'len', text: clockShort(seconds) } : null]
  const done = analysis && !analysis.time_only
  if (done) {
    const mine = Number.isFinite(own) && own > 0
    const bpm = mine ? own : analysis.tempo_global && Number(analysis.tempo_global.bpm)
    // p13b-aud item 1: the meter the artist set (Bar 1 + meter, by hand or Hermes) before the detected one.
    const meter = Number.isInteger(beatsPerBar) && beatsPerBar > 0 ? `${beatsPerBar}/4`
      : analysis.meter && analysis.meter.status === 'fixed' && Number.isInteger(analysis.meter.value) ? `${analysis.meter.value}/4` : ''
    const key = musicKeyFact(analysis)
    const word = mine ? 'sure' : trust && trust.word ? trust.word : 'sure'
    const mark = word === 'unsure' || word === 'varies' ? '?' : ''
    parts.push(bpm > 0 ? { id: 'tempo', text: `${Math.round(bpm * 10) / 10}${mark} BPM`, mine, word } : null, meter ? { id: 'meter', text: meter } : null,
      key ? { id: 'key', text: key.text, sure: key.sure } : null)
  } else if (probe) {
    parts.push({ id: 'rate', text: rateText(probe.sample_rate) }, { id: 'ch', text: channelText(probe.channels) })
  }
  return parts.filter(part => part && part.text)
}

/** /media/probe of one sound file (cached per path for the session). */
const PROBES = new Map()
function useAudioProbe(path, approvedRoots) {
  const [probe, setProbe] = useState(() => (path && PROBES.get(path)) || null)
  useEffect(() => {
    let live = true
    if (!path) { setProbe(null); return undefined }
    if (PROBES.has(path)) { setProbe(PROBES.get(path)); return undefined }
    setProbe(null)
    rest('/media/probe', { method: 'POST', body: { path, ...requestContext(approvedRoots || []) }, timeoutMs: 30_000 })
      .then(out => { if (out && !out.error && (out.sample_rate || out.channels)) { const p = { sample_rate: out.sample_rate, channels: out.channels }; PROBES.set(path, p); if (live) setProbe(p) } })
      .catch(() => {})
    return () => { live = false }
  }, [path, (approvedRoots || []).join('|')])
  return probe
}

function AudioEditHead({ track, seconds, analysis, approvedRoots, bpm = null, tempoTitle = '', trust = null, beatsPerBar = null, fileOnly = false }) {
  const probe = useAudioProbe(fileOnly ? null : track, approvedRoots)
  if (!track) return null
  // w18-aedit item 5 (AUD-136; board 2a header "long-song.wav"; maintainer review): the header names the
  // file only; length, tempo, meter and key are read in the inspector (Tempo, Meter, Key) and the transport.
  const parts = fileOnly ? [] : audioFileFactParts({ seconds, probe, analysis, bpm, trust, beatsPerBar })
  const span = part => part.id === 'tempo'
    ? jsx('span', { className: 'aud-file-tempo', 'data-testid': 'aud-tempo', 'data-own': part.mine ? 'true' : 'false', 'data-trust': part.word, title: tempoTitle || (part.mine ? 'Your tempo' : 'Detected tempo'), children: part.text }, part.id)
    : part.id === 'key'
      ? jsx('span', { className: `aud-file-key ${part.sure ? 'is-sure' : 'is-unsure'}`, 'data-testid': 'aud-key', 'data-sure': part.sure ? 'true' : 'false', title: part.sure ? 'Detected key' : 'Detected key · unsure', children: part.text }, part.id)
      : jsx('span', { children: part.text }, part.id)
  const children = []
  parts.forEach(part => { children.push(' · ', span(part)) })
  return jsxs('span', { className: 'aud-file', 'data-testid': 'aud-file', 'data-doc-title': '', title: basename(track), children: [
    jsx('b', { className: 'aud-file-n', 'data-testid': 'fmu-track', children: basename(track) }, 'n'),
    parts.length ? jsx('span', { className: 'aud-file-f', 'data-testid': 'aud-file-facts', children }, 'f') : null
  ] })
}

const AUDIO_EDIT_HEAD_CSS = `
.aud-file{display:inline-flex;align-items:baseline;min-width:0;max-width:60ch;overflow:hidden;white-space:nowrap;font-size:var(--fw-fs,.75rem)}
.aud-file-n{font-weight:600;color:var(--ui-text-primary);overflow:hidden;text-overflow:ellipsis;min-width:0}
.aud-file-f{flex:none;color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.aud-file-tempo,.aud-file-key.is-sure{color:var(--ui-text-primary)}
.aud-file-key.is-unsure{color:var(--ui-text-secondary)}
`

/** w18-aedit item 5 (owner audit 9): the key as the inspector writes it ("G♯ minor", sharps and flats as signs). */
const audioKeyText = key => (key ? `${String(key.name).replace('#', '\u266F').replace(/^([A-G])b$/, '$1\u266D')} ${key.mode}` : '')

export { AUDIO_EDIT_HEAD_CSS, AudioEditHead, audioFileFactParts, audioFileFacts, audioKeyText }
