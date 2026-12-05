// The Music page's bridge snapshot (studio.music-ui-state/1) and the window id: split out of music-bridge-snapshot.js
// (lane w4-audio item 4, source-size cap) with the original text unchanged; music-bridge-snapshot.js re-exports them.
import { musicMarkerHeadValue } from "../markers/music-marker-ui.js";
import { musicBeatEngineFact, tempoTrust } from "../timing/tempo-trust.js";
import { musicAccentRows, musicEnergyRows, musicKeyFact } from "./music-layers.js";

function musicBridgeSnapshot({
  contextKey,
  contextEpoch,
  projectId,
  activeTab,
  surfaceVisible,
  trackName,
  trackSha256,
  analysisStatus,
  analysisAvailable,
  duration,
  selection,
  transport,
  notice,
  music = undefined
}) {
  const safeTrackName = typeof trackName === 'string' && trackName ? trackName.slice(0, 260) : null
  const safeSha = typeof trackSha256 === 'string' && /^[0-9a-f]{64}$/.test(trackSha256) ? trackSha256 : null
  const safeDuration = Number.isFinite(Number(duration)) && Number(duration) >= 0 ? Number(duration) : null
  const out = {
    schema: 'studio.music-ui-state/1',
    context_key: typeof contextKey === 'string' && contextKey ? contextKey.slice(0, 160) : 'no-project',
    context_epoch: typeof contextEpoch === 'string' && contextEpoch ? contextEpoch.slice(0, 160) : 'unknown',
    project_id: typeof projectId === 'string' ? projectId : null,
    active_tab: typeof activeTab === 'string' ? activeTab.slice(0, 32) : 'music',
    surface_visible: Boolean(surfaceVisible),
    track: {
      selected: Boolean(safeTrackName),
      name: safeTrackName,
      sha256: safeSha
    },
    analysis: {
      status: ['none', 'loading', 'ready', 'error'].includes(analysisStatus) ? analysisStatus : 'none',
      available: Boolean(analysisAvailable),
      duration: safeDuration
    },
    selection: selection && Number.isFinite(Number(selection.start)) && Number.isFinite(Number(selection.end))
      ? { start: Number(selection.start), end: Number(selection.end) }
      : null,
    transport: {
      status: typeof transport?.status === 'string' ? transport.status.slice(0, 40) : 'no_source',
      ready: Boolean(transport?.ready),
      playing: Boolean(transport?.playing),
      logical_time: Number.isFinite(Number(transport?.logicalTransportTime))
        ? Number(transport.logicalTransportTime)
        : null,
      media_duration: Number.isFinite(Number(transport?.mediaDuration)) ? Number(transport.mediaDuration) : null,
      error_code: typeof transport?.errorCode === 'string' ? transport.errorCode.slice(0, 96) : null
    },
    notice: {
      tone: ['info', 'success', 'warning', 'error'].includes(notice?.tone) ? notice.tone : 'info',
      text: typeof notice?.text === 'string' ? notice.text.slice(0, 240) : ''
    }
  }
  // fs-music: the same key / accents / energy / layers / timing values the work surface shows.
  if (music) out.music = musicBridgeMusicBlock(music)
  return out
}

const MUSIC_BRIDGE_TIMING_STATES = ['none', 'default', 'dirty', 'saving', 'saved', 'conflict']
const MUSIC_BRIDGE_KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
function musicBridgeMusicBlock({ analysis, layers, timing, editor = null }) {
  const key = musicKeyFact(analysis)
  const accents = musicAccentRows(analysis)
  const energy = musicEnergyRows(analysis)
  const peak = energy.reduce((best, row) => (!best || row.value > best.value ? row : best), null)
  const finite = value => (Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null)
  const trust = timing?.trust || tempoTrust(analysis, null)
  const engine = musicBeatEngineFact(analysis)
  const status = s => (typeof s === 'string' && /^[a-z_]{1,24}$/.test(s) ? s : null)
  return {
    key: key && MUSIC_BRIDGE_KEY_NAMES.includes(key.name) ? { name: key.name, mode: key.mode, sure: key.sure } : null,
    accents: {
      count: accents.length,
      strongest: [...accents].sort((a, b) => b.level - a.level || a.time - b.time).slice(0, 8).map(row => ({ time: row.time, level: Math.round(row.level * 1000) / 1000 }))
    },
    energy: { points: energy.length, peak_time: peak ? peak.time : null },
    layers: { accents: layers?.accents !== false, energy: layers?.energy !== false },
    // fs-beat: the one tempo trust value the head and the inspector show, and its source.
    tempo: {
      word: trust.word, reason: trust.reason_code || null, status: status(analysis?.tempo_global?.status), meter_status: status(analysis?.meter?.status),
      engine: engine ? engine.id : null, decoder: engine && engine.decoder ? String(engine.decoder).slice(0, 24) : null
    },
    timing: {
      state: MUSIC_BRIDGE_TIMING_STATES.includes(timing?.timingState) ? timing.timingState : 'none',
      preview_bpm: timing?.layer?.kind === 'preview' ? finite(timing.layer.bpm) : null,
      bar_one: finite(timing?.barOne),
      // p13-aud item 2: the meter Hermes reads (the artist's beats per bar, null while detected).
      beats_per_bar: Number.isInteger(timing?.beatsPerBar) ? timing.beatsPerBar : null,
      // p13b-aud item 1: how many bar lines the artist's grid draws (null without the artist's bars).
      bars: Array.isArray(timing?.bars) && timing.bars.length ? timing.bars.length : null
    },
    // fs-music4: the editor state the transport shows (what plays, loop).
    ...(editor ? { editor: musicBridgeEditorBlock(editor) } : {}),
    // w17-ainsp item 1: the Audio inspector, shown or hidden, and its tab. w17-ainspc item 4: the Markers head text.
    ...(timing?.inspectorState && ['song', 'history', 'marker', 'stem'].includes(timing.inspectorState.tab) ? { inspector: { open: timing.inspectorState.open === true, tab: timing.inspectorState.tab, ...(timing?.markers ? { markers: musicMarkerHeadValue({ markers: timing.markers.markers || [], sections: Array.isArray(timing?.readoutSections?.sections) ? timing.readoutSections.sections.map(x => ({ time: x.time, label: x.name })) : Array.isArray(timing?.parts) ? timing.parts : analysis?.sections, bars: Array.isArray(timing?.bars) && timing.bars.length ? timing.bars : analysis?.downbeats, beats: analysis?.beats, barStarts: timing?.barStarts || null }) } : {}) } } : {}),
    // w25-audio2 items 2/3: the transport's Bar.Beat and level meter, and the numbered sections + pickup, as the page shows them.
    ...(timing?.readout ? { readout: { bar_beat: typeof timing.readout.bar_beat === 'string' ? timing.readout.bar_beat.slice(0, 12) : null, level: Number.isFinite(timing.readout.level) ? timing.readout.level : null, ...(Array.isArray(timing.readout.sections) ? { sections: timing.readout.sections.slice(0, 64) } : {}), ...(Number.isFinite(timing.readout.pickup) ? { pickup: timing.readout.pickup } : {}) } } : {}),
    // fs-music4 S4: this song's Timeline markers (kind music) and hot cues.
    ...(Array.isArray(timing?.markers?.markers) ? { markers: timing.markers.markers.slice(0, 200).map(m => ({ id: m.id, time: Math.round(m.time * 1000) / 1000, frame: m.frame, cue: m.cue, by: m.by })) } : {})
  }
}

function musicBridgeEditorBlock(editor) {
  return {
    play_mode: editor.playMode === 'song' || editor.playMode === 'range' ? editor.playMode : null,
    loop: editor.loop === true,
    snap: editor.snap !== false
  }
}

function createMusicBridgeWindowId() {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, '0').slice(0, 32)
  return `win_${uuid.slice(0, 32)}`
}
export { createMusicBridgeWindowId, musicBridgeMusicBlock, musicBridgeSnapshot };
