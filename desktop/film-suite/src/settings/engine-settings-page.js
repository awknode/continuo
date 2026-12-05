// Lane w41-settings item 4 (FRM-046): Continuo's own entry in Hermes Settings > Plugins.
// Lane w41-folders item 3: three rows - the ComfyUI address, the ComfyUI folder, the models folder. Each row: the field,
// its own Save (filled only while it can save, so a row has one accent at most and an off Save reads as off) and one
// quiet line with the value in use. Every fact is said once (maintainer review): no prefix, no word on where a value comes
// from, no variable name on the surface, and a Test that confirms the quiet line adds no second line. Built from the SDK's settings primitives
// (ListRow, Input, Button, ConfirmDialog) so it reads like core Settings. A folder is chosen through the host's folder
// door (ctx.files.requestFolder: the app's own dialog; the folder becomes a grant the artist sees and can take back)
// when the host has it; the path can always be typed.
// One read and one write path (GET/PUT /settings, Hermes' own writer): the automatic "Agent settings" form Hermes folds
// under this entry writes the same keys, and a save from either side announces plugin.film-suite.settings.changed, on
// which this page reads again, so the two never show two values.
import { Button, ConfirmDialog, Input, ListRow, host } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { canRequestFolder, requestFolder } from "../shared/api/sdk-doors.js";
import { useCallback, useEffect, useRef, useState } from "../shared/util/react.js";

const SETTINGS_EVENT = 'plugin.film-suite.settings.changed'
const LOCAL_PORTS = [8188, 8000] // the order the backend looks on this machine
// Test and Choose… share one width, so the three fields start on one edge.
const SIDE_BUTTON = { minWidth: '6rem' }
// Hermes' own error colour token, named once (the design ratchet reads a literal "red" in a colour property as raw).
const FAILED_COLOR = 'var(--ui-red)'

/** Whether an address names this machine (the agent's limit; the page asks once before another machine). */
function isThisMachine(value) {
  const text = String(value || '').trim()
  if (!text) return true
  try {
    const host = new URL(text).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host)
  } catch {
    return true // not an address at all: the backend states that fact
  }
}

/** The SDK throws "<status>: <json body>" on an HTTP error; the body's error message is the fact to show. */
function restFailure(error) {
  const text = String((error && error.message) || error || '')
  const body = text.replace(/^\d{3}:\s*/, '')
  try {
    const parsed = JSON.parse(body)
    const message = parsed && parsed.error && parsed.error.message
    if (message) return String(message)
  } catch { /* not JSON */ }
  return 'Continuo did not answer'
}

/** "No answer at 127.0.0.1:8188 or :8000": the addresses asked, the host said once. */
function noAnswer(tried) {
  const list = (tried || []).filter(Boolean)
  if (!list.length) return ''
  const host = label => label.slice(0, label.lastIndexOf(':'))
  return 'No answer at ' + list.map((label, i) => (i && host(label) === host(list[0]) ? label.slice(label.lastIndexOf(':')) : label)).join(' or ')
}

/** The address row's quiet line as segments (joined by " · "): the address in use and what answers there.
 *  ``shown`` is what the field itself shows: an address the field already shows is not repeated under the title. */
function addressSegments(field, shown = '') {
  if (!field) return []
  if (field.source === 'none') return [noAnswer(field.tried) || field.reason || '']
  if (!field.address) return [field.reason || '']
  const same = String(shown || '').trim().replace(/^[a-z]+:\/\//i, '').replace(/\/$/, '').toLowerCase() === field.address
  return [same ? '' : field.address, field.version ? `ComfyUI ${field.version}` : field.reachable === false ? 'no answer' : '']
}

/** One quiet line: the address in use and where it comes from. */
function sourceLine(field) {
  return addressSegments(field).filter(Boolean).join(' · ')
}

const FOLDERS = {
  comfy_root: { title: 'ComfyUI folder', miss: 'no models folder' },
  comfy_models: { title: 'Models folder', miss: 'no model folders' }
}
const PLACEHOLDER = 'Auto' // an empty field: Continuo finds the value itself

const samePath = (a, b) => { const n = v => String(v || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); return Boolean(n(a)) && n(a) === n(b) }

/** A folder row's quiet line as segments: the folder in use, and what is wrong with it. ``shown`` is what the field
 *  itself shows: a folder the field already shows is not repeated under the title. */
function folderSegments(key, field, shown = '') {
  if (!field) return []
  const spec = FOLDERS[key]
  if (!field.folder) return [field.reason || '']
  if (field.reason && /network/.test(field.reason)) return [field.reason]
  const state = field.looks_like ? [] : [field.exists ? spec.miss : 'not found']
  return [samePath(shown, field.folder) ? '' : field.folder, ...state]
}

/** Lane w46-eg G-a (FRM-047): the other folders ComfyUI reads models from (backend ``folders``: the models folder
 *  elsewhere, ``<ComfyUI>/models``, each ``extra_model_paths.yaml`` folder), one path per line, the model kinds in its
 *  title. A folder the field or the quiet line already shows is not repeated. */
function otherFolders(field, shown = '') {
  if (!field || !Array.isArray(field.folders)) return []
  return field.folders.filter(f => f && f.path && !samePath(f.path, field.folder) && !samePath(f.path, shown))
}

function folderList(testid, folders) {
  if (!folders.length) return null
  return jsx('ul', {
    'data-testid': testid,
    style: { listStyle: 'none', margin: 0, padding: 0, overflowWrap: 'anywhere' },
    children: folders.map(f => jsx('li', { title: f.kinds && f.kinds.length ? f.kinds.join(', ') : undefined, children: f.path }, f.path))
  })
}

/** A quiet line that never breaks right after a separator: each "· segment" stays together, and the line may break
 *  only before a dot (the space stays outside the unbreakable part). */
function quietLine(testid, segments, failed = false) {
  const parts = segments.filter(Boolean)
  if (!parts.length) return undefined // nothing to add to what the field shows: no empty line
  return jsx('span', {
    'data-testid': testid,
    'data-failed': failed ? 'true' : undefined,
    // a long folder path fills the line instead of leaving "In use:" alone; a failed Test colours the fact it confirms
    style: failed ? { overflowWrap: 'anywhere', color: FAILED_COLOR } : { overflowWrap: 'anywhere' },
    children: parts.flatMap((text, i) => (i === 0 ? [text] : [' ', jsx('span', { style: { whiteSpace: 'nowrap' }, children: '· ' + text }, i)]))
  })
}

/** Save: filled (the row's one primary action) only while it can save; off, it is an outline at half strength. */
function saveButton(testid, why, onClick) {
  return jsx(Button, {
    type: 'button', variant: why ? 'outline' : 'default', 'data-testid': testid, disabled: Boolean(why),
    style: why ? { opacity: 0.5 } : undefined, title: why ? `Save · ${why}` : 'Save', onClick, children: 'Save'
  })
}

function resultLine(testid, result) {
  return jsx('div', {
    'data-testid': testid,
    'data-ok': result ? String(result.ok) : '',
    'aria-live': 'polite',
    // No reserved line while it says nothing: the control stays level with its label and description.
    style: result && result.text ? { marginTop: 4, fontSize: 'var(--conversation-caption-font-size)', color: result.ok ? 'var(--ui-text-secondary)' : FAILED_COLOR } : undefined,
    children: result ? result.text : ''
  })
}

/** A row's draft follows the saved value until the artist types; a save or settings.changed hands it back. */
function useDraft(field, epoch) {
  const [draft, setDraft] = useState('')
  const touched = useRef(false)
  useEffect(() => { touched.current = false }, [epoch])
  useEffect(() => { if (field && !touched.current) setDraft(field.value || '') }, [field, epoch])
  const edit = value => { touched.current = true; setDraft(value) }
  return [draft, edit, () => { touched.current = false }]
}

function AddressRow({ rest, field, epoch, onSettings }) {
  const [draft, edit, release] = useDraft(field, epoch)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(false)

  useEffect(() => { setResult(null) }, [epoch]) // a change from elsewhere: the last Test no longer describes it

  const locked = Boolean(field && field.variable_set)
  const saved = (field && field.value) || ''
  const value = draft.trim()
  const unchanged = value === saved
  const missed = Boolean(result && !result.ok && !result.text) // Test confirmed the quiet line's "no answer"

  // A hit at the address the quiet line already shows adds nothing; another address is named with what answers there.
  const answers = (answer, shown) => ({ ok: true, text: answer.address === shown ? '' : [answer.address, answer.version ? `ComfyUI ${answer.version}` : ''].filter(Boolean).join(' · ') })
  const miss = reason => String(reason || 'No answer').replace(/^No ComfyUI answers at /, 'No answer at ')
  const test = async () => {
    setBusy('test')
    try {
      if (!value) {
        // The empty field means this machine: both ports are asked, in the backend's order, then the page reads again.
        let answer = null
        for (const port of LOCAL_PORTS) {
          answer = await rest('/settings/test', { method: 'POST', body: { comfy_url: `http://127.0.0.1:${port}` } })
          if (answer && answer.ok) break
        }
        const data = await rest('/settings')
        const now = data && data.settings && data.settings.comfy_url
        if (now) onSettings(data.settings)
        if (answer && answer.ok) setResult(answers(answer, now && now.reachable ? now.address : null))
        // A miss that the quiet line already states is said once: that line turns red, no second sentence under it.
        else setResult({ ok: false, text: now && now.source === 'none' ? '' : noAnswer(LOCAL_PORTS.map(port => `127.0.0.1:${port}`)) })
        return
      }
      const answer = await rest('/settings/test', { method: 'POST', body: { comfy_url: value } })
      setResult(answer && answer.ok ? answers(answer, field && field.reachable ? field.address : null) : { ok: false, text: miss(answer && answer.reason) })
    } catch (error) {
      setResult({ ok: false, text: restFailure(error) })
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      const data = await rest('/settings', { method: 'PUT', body: { comfy_url: value } })
      release()
      if (data && data.settings) onSettings(data.settings)
      setResult(null)
    } catch (error) {
      setResult({ ok: false, text: restFailure(error) })
    } finally {
      setBusy('')
    }
  }

  const ask = () => { if (isThisMachine(value)) void save(); else setConfirm(true) }
  const saveWhy = locked ? 'FILM_SUITE_COMFY_URL is set' : unchanged ? 'No change' : busy ? 'Busy' : ''
  const testWhy = locked ? 'FILM_SUITE_COMFY_URL is set' : busy ? 'Busy' : ''
  let otherHost = ''
  try { otherHost = new URL(value).host } catch { otherHost = value }

  return jsxs('div', {
    'data-testid': 'continuo-settings-row-comfy_url',
    children: [
      jsx(ListRow, {
        title: 'ComfyUI address',
        description: quietLine('continuo-settings-source', addressSegments(field, locked ? field.variable_value : draft), missed),
        action: jsxs('div', {
          style: { display: 'flex', gap: 'var(--fw-gap-sm, 6px)', alignItems: 'center', width: '100%' },
          children: [
            jsx(Input, {
              'data-testid': 'continuo-settings-address',
              'aria-label': 'ComfyUI address',
              value: locked ? (field.variable_value || '') : draft,
              readOnly: locked,
              'aria-readonly': locked || undefined,
              style: locked ? { opacity: 0.6 } : undefined,
              title: locked ? 'Read-only · FILM_SUITE_COMFY_URL sets the address' : undefined,
              placeholder: PLACEHOLDER,
              spellCheck: false,
              onChange: event => { edit(event.target.value); setResult(null) },
              onKeyDown: event => { if (event.key === 'Enter' && !saveWhy) ask() }
            }),
            jsx(Button, { type: 'button', variant: 'outline', 'data-testid': 'continuo-settings-test', style: SIDE_BUTTON, disabled: Boolean(testWhy), title: testWhy ? `Test · ${testWhy}` : 'Test', onClick: () => { void test() }, children: 'Test' }),
            saveButton('continuo-settings-save', saveWhy, ask)
          ]
        }),
        below: resultLine('continuo-settings-result', result)
      }),
      jsx(ConfirmDialog, {
        open: confirm,
        onClose: () => setConfirm(false),
        onConfirm: async () => { await save() },
        dismissOnConfirm: true,
        title: `Use ${otherHost}?`,
        description: `Continuo sends every prompt and picture of its ComfyUI work to ${otherHost}.`,
        confirmLabel: 'Use this address'
      })
    ]
  })
}

function FolderRow({ rest, name, field, epoch, onSettings }) {
  const spec = FOLDERS[name]
  const [draft, edit, release] = useDraft(field, epoch)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState('')
  const id = s => `continuo-settings-${name}-${s}`

  useEffect(() => { setResult(null) }, [epoch]) // a change from elsewhere: an old refusal no longer describes the row

  const locked = Boolean(field && field.variable_set)
  const value = draft.trim()
  const unchanged = value === ((field && field.value) || '')
  const variable = (field && field.variable) || ''

  const save = async () => {
    setBusy('save')
    try {
      const data = await rest('/settings', { method: 'PUT', body: { [name]: value } })
      release()
      if (data && data.settings) onSettings(data.settings)
      setResult(null)
    } catch (error) {
      setResult({ ok: false, text: restFailure(error) })
    } finally {
      setBusy('')
    }
  }

  const choose = async () => {
    setBusy('choose')
    try {
      const path = await requestFolder()
      if (path) { edit(path); setResult(null) }
    } finally {
      setBusy('')
    }
  }

  // A long path shows its end (the folder's own name) while the field is not being edited.
  const rowRef = useRef(null)
  const showEnd = () => {
    const input = rowRef.current && rowRef.current.querySelector('input')
    if (input && document.activeElement !== input) input.scrollLeft = input.scrollWidth
  }
  useEffect(showEnd, [draft, field])

  const saveWhy = !field ? 'Loading' : locked ? `${variable} is set` : unchanged ? 'No change' : busy ? 'Busy' : ''
  const chooseWhy = !field ? 'Loading' : locked ? `${variable} is set` : busy ? 'Busy' : ''

  return jsx('div', {
    'data-testid': `continuo-settings-row-${name}`,
    'data-source': field ? field.source : 'loading',
    ref: rowRef,
    onBlur: showEnd,
    children: jsx(ListRow, {
      title: spec.title,
      description: (() => {
        const shown = locked ? field.variable_value : draft
        const line = quietLine(id('source'), folderSegments(name, field, shown))
        const list = folderList(id('folders'), otherFolders(field, shown))
        return list ? jsxs('div', { children: [line, list] }) : line
      })(),
      action: jsxs('div', {
        style: { display: 'flex', gap: 'var(--fw-gap-sm, 6px)', alignItems: 'center', width: '100%' },
        children: [
          jsx(Input, {
            'data-testid': id('path'),
            'aria-label': spec.title,
            value: locked ? (field.variable_value || '') : draft,
            readOnly: locked,
            'aria-readonly': locked || undefined,
            style: locked ? { opacity: 0.6 } : undefined,
            title: locked ? `Read-only · ${variable} sets the folder` : undefined,
            placeholder: PLACEHOLDER,
            spellCheck: false,
            onChange: event => { edit(event.target.value); setResult(null) },
            onKeyDown: event => { if (event.key === 'Enter' && !saveWhy) void save() }
          }),
          canRequestFolder() ? jsx(Button, { type: 'button', variant: 'outline', 'data-testid': id('choose'), style: SIDE_BUTTON, disabled: Boolean(chooseWhy), title: chooseWhy ? `Choose · ${chooseWhy}` : 'Choose a folder', onClick: () => { void choose() }, children: 'Choose…' }) : null,
          saveButton(id('save'), saveWhy, () => { void save() })
        ]
      }),
      below: resultLine(id('result'), result)
    })
  })
}

// Lane w47-q2: ComfyUI's models are freed this many minutes after Continuo's last job (0 = never); the artist's own
// ComfyUI work keeps its models while he works (backend generation/engine_idle.py). One plain row, the same PUT.
const MINUTES_MAX = 1440

function MinutesRow({ rest, field, epoch, onSettings }) {
  const [draft, setDraft] = useState('')
  const touched = useRef(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const saved = field && field.value != null ? String(field.value) : ''
  useEffect(() => { touched.current = false; setResult(null) }, [epoch])
  useEffect(() => { if (field && !touched.current) setDraft(saved) }, [field, epoch, saved])

  const value = draft.trim()
  const minutes = /^\d{1,4}$/.test(value) ? Number(value) : NaN
  const valid = Number.isInteger(minutes) && minutes <= MINUTES_MAX

  const save = async () => {
    setBusy(true)
    try {
      const data = await rest('/settings', { method: 'PUT', body: { unload_after_minutes: minutes } })
      touched.current = false
      if (data && data.settings) onSettings(data.settings)
      setResult(null)
    } catch (error) {
      setResult({ ok: false, text: restFailure(error) })
    } finally {
      setBusy(false)
    }
  }

  const saveWhy = !field ? 'Loading' : !valid ? `0 to ${MINUTES_MAX}` : value === saved ? 'No change' : busy ? 'Busy' : ''
  return jsx('div', {
    'data-testid': 'continuo-settings-row-unload_after_minutes',
    children: jsx(ListRow, {
      title: 'Free graphics memory after',
      description: quietLine('continuo-settings-minutes-source', ['Minutes · 0 = never']),
      action: jsxs('div', {
        style: { display: 'flex', gap: 'var(--fw-gap-sm, 6px)', alignItems: 'center', width: '100%' },
        children: [
          jsx(Input, {
            'data-testid': 'continuo-settings-minutes',
            'aria-label': 'Free graphics memory after (minutes)',
            type: 'number', min: 0, max: MINUTES_MAX, step: 1, inputMode: 'numeric',
            value: draft,
            placeholder: field ? String(field.default) : '',
            onChange: event => { touched.current = true; setDraft(event.target.value); setResult(null) },
            onKeyDown: event => { if (event.key === 'Enter' && !saveWhy) void save() }
          }),
          saveButton('continuo-settings-minutes-save', saveWhy, () => { void save() })
        ]
      }),
      below: resultLine('continuo-settings-minutes-result', result)
    })
  })
}

function EngineSettingsPage({ rest }) {
  const [settings, setSettings] = useState(null)
  const [epoch, setEpoch] = useState(0)

  const read = useCallback(async () => {
    try {
      const data = await rest('/settings')
      if (data && data.settings && data.settings.comfy_url) setSettings(data.settings)
    } catch (error) {
      setSettings({ comfy_url: { source: 'none', reason: restFailure(error), value: '' } })
    }
  }, [rest])

  useEffect(() => { void read() }, [read])
  useEffect(() => {
    const off = host && typeof host.onEvent === 'function' ? host.onEvent(SETTINGS_EVENT, () => { setEpoch(n => n + 1); void read() }) : null
    return () => { if (typeof off === 'function') off() }
  }, [read])

  const address = settings && settings.comfy_url
  return jsxs('div', {
    'data-testid': 'continuo-settings',
    'data-source': address ? address.source : 'loading',
    children: [
      jsx(AddressRow, { rest, field: address || null, epoch, onSettings: setSettings }),
      ...Object.keys(FOLDERS).map(name => jsx(FolderRow, { rest, name, field: (settings && settings[name]) || null, epoch, onSettings: setSettings }, name)),
      jsx(MinutesRow, { rest, field: (settings && settings.unload_after_minutes) || null, epoch, onSettings: setSettings })
    ]
  })
}

/** Register the page; hosts without the settings door keep everything else. */
function registerEngineSettings(ctx) {
  if (!ctx || typeof ctx.registerSettingsPage !== 'function') return null
  const rest = (...args) => ctx.rest(...args)
  return ctx.registerSettingsPage({
    id: 'engine',
    title: 'Continuo',
    icon: 'device-camera-video',
    render: () => jsx(EngineSettingsPage, { rest })
  })
}

export { EngineSettingsPage, folderSegments, isThisMachine, otherFolders, registerEngineSettings, sourceLine };
