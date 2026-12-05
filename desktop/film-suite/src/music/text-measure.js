// Migrated declarations: original text and comments preserved.



// ---------------------------------------------------------------------------
// Film Suite Music module: professional timeline view (MusicTimeline
// variant 'pro'). It renders the SAME transport/selection state as the classic
// view (MusicTimeline owns audio, transport, bridge); this is presentation
// only: ruler (time + bars), section lane, smooth waveform, IN/OUT flags with a
// shaded selection, beat/downbeat markers, one playhead, transport under the
// detail view and a compact event list.
// ---------------------------------------------------------------------------
let musicProMeasureContext = null
function musicProTextWidth(text) {
  try {
    if (!musicProMeasureContext && typeof document !== 'undefined') musicProMeasureContext = document.createElement('canvas').getContext('2d')
    if (musicProMeasureContext) {
      musicProMeasureContext.font = '12px ui-sans-serif, system-ui, sans-serif'
      return Math.ceil(musicProMeasureContext.measureText(text).width) + 6
    }
  } catch {
    // fall through to the estimate
  }
  return String(text).length * 8 + 6
}

export { musicProMeasureContext, musicProTextWidth };
