// The Analysis section of the Audio Edit inspector (Tafel 2 D2.s2a/s2b1-2 `songSecs`: Model select in the Local group, Run),
// moved out of music-bridge-snapshot.js unchanged (lane w18-aedit, source-size cap). Same testids and handlers.
import { jsx, jsxs } from "react/jsx-runtime";

// Lane w36-audio item 2: every operation names the file it works on (the open source).
const fileOf = path => String(path || '').split(/[\\/]/).pop() || 'the open file'

function audioAnalysisSection({ source = '', engines, engine, engineHint, engineFact, engineTitle, analyseRunning, analysePct, timeOnly, busy, analyse, timing, onAnalyse, onAnalyseEngine, onStopAnalysis, onShowEngine }) {
  const engineRows = engines.length ? engines : [{ id: 'librosa', label: 'librosa', installed: true }]
  return {
      state: analyseRunning ? 'running' : timeOnly ? 'none' : 'done',
      // Open while there is something to do here: before / during the analysis, or when the map could not be read.
      open: Boolean(timeOnly || analyseRunning || timing?.unavailable),
      // The engine that made the shown result, by name, with the fallback reason in its tooltip (was the Analysis row's mpro-engine fact).
      value: analyseRunning ? `Analysing · ${analysePct} %` : timeOnly ? 'none' : jsx('span', { 'data-testid': engineFact?.fallback ? 'mpro-engine-fact' : undefined, title: engineFact?.fallback ? engineTitle : undefined, children: engineFact?.fallback ? 'Beats · basic' /* w39-p2-detail2 (decided): the reason is the tooltip */ : `${engineFact && engineFact.text ? engineFact.text : 'Analysis'} · done` }),
      body: jsxs('div', { className: 'mti-an', 'data-testid': 'mpro-analyse-box', 'data-state': analyseRunning ? 'running' : timeOnly ? 'none' : 'done', children: [
        jsxs('div', { className: 'fw-prow', children: [
          jsx('span', { className: 'fw-lbl', children: 'Model' }, 'l'),
          jsxs('div', { className: 'fw-pctl mti-ctl', children: [
            // w18-aedit item 5 (AUD-137; board D2.s2a: Model, Run, no second select): after an analysis the one Model select
            // shows that engine's stored result (the old "Shown" select's action), before it picks the engine Analyse runs.
            jsx('select', { className: 'fw-select', 'data-testid': 'mpro-engine', 'aria-label': 'Beat and section model', title: engineHint || 'Beat and section model', value: engine, disabled: analyseRunning || busy, onChange: event => (!timeOnly && onShowEngine ? onShowEngine(event.target.value) : onAnalyseEngine?.(event.target.value)), children: jsx('optgroup', { label: 'Local', children: engineRows.map(e => jsx('option', { value: e.id, disabled: e.installed === false, children: e.installed === false ? `${e.label} (not installed)` : e.label }, e.id)) }) }, 'e')
          ] }, 'c')
        ] }, 'model'),
        jsxs('div', { className: 'fw-prow', children: [
          jsx('span', { className: 'fw-lbl', children: 'Run' }, 'l'),
          jsxs('div', { className: 'fw-pctl mti-ctl', children: analyseRunning
            ? [jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary', 'data-testid': 'mpro-analyse-stop', title: 'Stop the analysis (nothing is kept)', onClick: onStopAnalysis, children: 'Stop' }, 's'),
               jsx('span', { className: 'mti-meta', role: 'status', 'data-testid': 'mpro-analyse-status', children: `Analysing · ${analysePct} %` }, 'p')]
            : timing?.unavailable
              ? [jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary', 'data-testid': 'fmu-map-retry', title: 'Read tempo and meter again', onClick: timing.onRetry, children: 'Read tempo again' }, 'rt')]
              : [jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary mti-fill', 'data-testid': 'mpro-analyse', disabled: busy || Boolean(analyse?.error), title: analyse?.error || (timeOnly ? `Find tempo, meter, bar 1, beats and sections of ${fileOf(source)}` : `Analyse ${fileOf(source)} again`), onClick: onAnalyse, children: busy ? 'Analysing…' : timeOnly ? 'Analyse' : 'Re-analyse' }, 'an'),
                 timeOnly && engineHint ? jsx('span', { className: 'mti-meta', 'data-testid': 'mpro-analyse-hint', title: 'Runs on this machine; the result is kept for this file', children: engineHint }, 'n') : null]
          }, 'c')
        ] }, 'run'),
      ] }, 'an')
    }
}

export { audioAnalysisSection }
