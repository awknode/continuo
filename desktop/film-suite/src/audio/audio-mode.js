// Audio page header (lane w3-audio, board E15 ①): Create | Edit, the same segmented switch as Image. One atom, so a
// click and the agent's music bridge action set_mode change the same value; the choice survives a restart.
import { atom, useValue } from "@hermes/plugin-sdk";
import { FwSeg } from "../shared/ui/primitives/slider.js";
import { storageGet, storageSet } from "../shared/api/storage.js";
import { jsx } from "react/jsx-runtime";

const AUDIO_MODE_KEY = 'filmSuite.audio.mode'
const AUDIO_MODES = ['create', 'edit']
// Read on first use, never at module load: in an import cycle this module can evaluate before storage.js.
const $audioMode = atom(null)
// The sound file open in Audio Edit (its path, '' = none): the Media column marks it (W10A-9).
const $audioOpenSong = atom('')
const storedMode = () => { const saved = storageGet(AUDIO_MODE_KEY, 'edit'); return AUDIO_MODES.includes(saved) ? saved : 'edit' }

// The stems panel's functions for the agent bridge (the same ones its buttons call); a plain ref object.
const $audioStemsApi = { current: null }
// The Effects section's functions for the agent bridge, the same way.
const $audioEffectsApi = { current: null }

function setAudioMode(mode) {
  if (!AUDIO_MODES.includes(mode)) return false
  $audioMode.set(mode)
  storageSet(AUDIO_MODE_KEY, mode)
  return true
}

function useAudioMode() {
  return [useValue($audioMode) || storedMode(), setAudioMode]
}

// The switch carries its own look so it reads the same in Create (inside .aud) and Edit (the song header).
const AUDIO_MODE_CSS = `
.fw-seg.aud-mode{display:inline-flex;flex:none;gap:2px;padding:2px;border:0;border-radius:var(--fw-r-track,5px);background:var(--fw-sel-track,var(--fw-track))}
.fw-seg.aud-mode>button{display:inline-flex;align-items:center;justify-content:center;min-height:var(--fw-ctl-h-sm,1.5rem);width:auto;padding:0 10px;border:1px solid transparent;border-radius:var(--fw-r1,3px);background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:.75rem;cursor:pointer}
.fw-seg.aud-mode>button[aria-pressed=true],.fw-seg.aud-mode>button[aria-pressed=true]:hover:not(:disabled){background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));border-color:transparent;box-shadow:var(--fw-sel-shadow,0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent));color:var(--ui-text-primary)}
`

function AudioModeSeg({ mode, onMode }) {
  return [jsx('style', { children: AUDIO_MODE_CSS }, 'css'), jsx(FwSeg, { label: 'Audio mode', testid: 'aud-mode', className: 'aud-mode', value: mode, onChange: onMode, options: [
    { id: 'create', label: 'Create', title: 'Speak a line with a local voice model', attrs: { className: 'fw-seg-b' } },
    { id: 'edit', label: 'Edit', title: 'Open a sound file: waveform, IN–OUT, analysis, stems', attrs: { className: 'fw-seg-b' } }
  ] }, 'seg')]
}

export { $audioEffectsApi, $audioMode, $audioOpenSong, $audioStemsApi, AUDIO_MODE_CSS, AUDIO_MODES, AudioModeSeg, setAudioMode, useAudioMode }
