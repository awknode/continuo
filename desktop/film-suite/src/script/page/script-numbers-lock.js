// View > Lock scene numbers (lane p5e-frm, script decision 17, SCR-069/060): the writer locks the scene numbers by hand
// like Final Draft's Production > Scene Numbers and Highland's Lock, through the same route as Hermes' verb
// (POST /projects/script/numbers = continuo_script_numbers). Locked, the sheet draws each heading's number left and
// right (script-write.js setNumbers, pdf.py columns); unlocking asks once (numbers may change when scenes move).
// The new value reaches Hermes in the published script state (numbers_locked, script-page.js scriptBridgeBase).
import { useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

function useNumbersLock({ data, editorRef, ownRest, projectRef, query, own, onError, setMenu }) {
  const locked = Boolean(data.state && data.state.numbers_locked)
  const [busy, setBusy] = useState(false)
  const run = async want => {
    setMenu(null)
    if (busy || want === locked) return
    setBusy(true)
    try {
      if (editorRef.current) await editorRef.current.flush()
      const current = Math.max(data.revision, editorRef.current ? editorRef.current.sync().revision : 0)
      const out = await ownRest('/projects/script/numbers', { method: 'POST', body: { project_ref: projectRef, expected_revision: current, by: 'artist', locked: want }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
      if (!out || out.error) { onError(want ? 'The scene numbers were not locked; the script changed meanwhile.' : 'The scene numbers were not unlocked; the script changed meanwhile.'); return }
      await query.refetch()
      if (editorRef.current) { await editorRef.current.refresh(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
    } finally { setBusy(false) }
  }
  // The item sits in View (wide bar) and in More (<= 900 px); the question opens where the item was.
  const item = jsxs('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': locked, disabled: busy, className: 'fss2-item fss2-item-row fw-b', 'data-testid': 'script-lock-numbers', 'data-view': 'numbers', title: locked ? 'Unlock scene numbers' : 'Lock scene numbers',
    onClick: event => { if (!locked) { void run(true); return } setMenu(event.currentTarget.closest('[data-group="more"]') ? 'unlock-more' : 'unlock') },
    children: [jsx('span', { children: 'Lock scene numbers' }, 'l'), jsx('span', { className: 'fss2-check', 'aria-hidden': 'true', children: locked ? '\u2713' : '' }, 'c')] }, 'ln')
  const ask = jsxs('div', { className: 'fss2-pop fss2-ask', role: 'alertdialog', 'aria-label': 'Unlock scene numbers?', 'data-testid': 'script-unlock-ask', children: [
    jsx('div', { className: 'fss2-ask-t', children: 'Unlock scene numbers?' }, 't'),
    jsx('div', { className: 'fss2-ask-m', children: 'Numbers may change.' }, 'm'),
    jsxs('div', { className: 'fss2-ask-b', children: [
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost', 'data-testid': 'script-unlock-cancel', onClick: () => setMenu(null), children: 'Cancel' }, 'c'),
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost', 'data-testid': 'script-unlock-confirm', autoFocus: true, onClick: () => void run(false), children: 'Unlock' }, 'u')
    ] }, 'b')
  ] }, 'ask')
  return { locked, busy, run, item, ask }
}

export { useNumbersLock }
