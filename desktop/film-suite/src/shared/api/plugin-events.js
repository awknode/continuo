// Weg A1: plugin push events and the one polling rule every poller uses.
// Events are hints only (the push-event design section 3b): the
// routes stay the truth, and a slow safety-net poll keeps running.
//
// Modes: 'unknown' (ping not answered yet), 'events' (push confirmed),
// 'off' (no host.onEvent, /events/ping missing or failed, or no event after
// a good ping), 'lost' (no event for 10 s while a job runs). Every mode but
// 'events' polls exactly as before Weg A1.
import { host } from "@hermes/plugin-sdk";
import { useEffect, useRef, useState } from "../util/react.js";
import { rest } from "./runtime.js";

const PLUGIN_EVENT_PREFIX = 'plugin.film-suite.'
// timeline.changed: announced by the timeline write/apply routes.
// script.changed: announced by every script write route (the open Script page takes Hermes' edits in).
// shoot.changed: PUT /projects/state (P3S-10 Video: the open Video page takes Hermes' settings in).
const PLUGIN_EVENT_NAMES = ['jobs.changed', 'media.changed', 'bridge.action', 'preview.frame', 'hello', 'timeline.changed', 'script.changed', 'shoot.changed', 'project.changed', 'subtitles.changed']
const PUSH_HELLO_WAIT_MS = 5_000
const PUSH_LOST_AFTER_MS = 10_000

const push = { mode: 'unknown', lastEventAt: 0, refs: 0, disposers: [], helloTimer: null }
const modeListeners = new Set()
const eventListeners = new Map()

function setPushMode(next) {
  if (push.mode === next) return
  push.mode = next
  for (const listener of [...modeListeners]) {
    try { listener(next) } catch { /* a listener never breaks the others */ }
  }
}

function pushMode() { return push.mode }
function isEventMode() { return push.mode === 'events' }

function receive(name, event) {
  push.lastEventAt = Date.now()
  setPushMode('events')
  const payload = event && typeof event === 'object' && event.payload && typeof event.payload === 'object' ? event.payload : {}
  for (const listener of [...(eventListeners.get(name) || [])]) {
    try { listener(payload) } catch { /* one consumer's error stays its own */ }
  }
}

// One host.onEvent per event name while anything in the page listens.
function retain() {
  push.refs += 1
  if (push.refs > 1 || !host || typeof host.onEvent !== 'function') return
  for (const name of PLUGIN_EVENT_NAMES) {
    try {
      const dispose = host.onEvent(PLUGIN_EVENT_PREFIX + name, event => receive(name, event))
      if (typeof dispose === 'function') push.disposers.push(dispose)
    } catch { /* no push for this name; polling covers it */ }
  }
}

function release() {
  push.refs = Math.max(0, push.refs - 1)
  if (push.refs) return
  for (const dispose of push.disposers.splice(0)) {
    try { dispose() } catch { /* already gone */ }
  }
  if (push.helloTimer) { clearTimeout(push.helloTimer); push.helloTimer = null }
  setPushMode('unknown')
}

// A good ping turns event mode on; the backend answers it with a hello
// broadcast. No event at all within 5 s means push does not reach this
// window, so polling goes back to today's rates.
async function ping() {
  if (!host || typeof host.onEvent !== 'function' || !rest) { setPushMode('off'); return }
  const askedAt = Date.now()
  let answer = null
  try {
    answer = await rest('/events/ping', { method: 'POST', body: {}, timeoutMs: 5_000 })
  } catch {
    answer = null
  }
  if (!push.refs) return
  if (!answer || answer.ok !== true) {
    if (push.lastEventAt < askedAt) setPushMode('off')
    return
  }
  setPushMode('events')
  if (push.helloTimer) clearTimeout(push.helloTimer)
  push.helloTimer = setTimeout(() => {
    push.helloTimer = null
    if (push.refs && push.lastEventAt < askedAt) setPushMode('off')
  }, PUSH_HELLO_WAIT_MS)
}

// The page holds the session: subscriptions plus one ping per mount.
function usePluginEventsSession() {
  useEffect(() => {
    retain()
    void ping()
    return release
  }, [])
}

function usePushMode() {
  const [mode, setMode] = useState(push.mode)
  useEffect(() => {
    setMode(push.mode)
    modeListeners.add(setMode)
    return () => { modeListeners.delete(setMode) }
  }, [])
  return mode
}

function useDocumentVisible() {
  const read = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  const [visible, setVisible] = useState(read)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onChange = () => setVisible(read())
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

// The rule: outside event mode, poll at today's fast rate (hidden or not).
// In event mode, poll at the safety-net rate while the module is visible or
// its own job runs; otherwise not at all (null). keepAlive pollers (the bridge
// heartbeats: they are how the agent sees an open pane, hidden or not) keep
// the safety-net rate in every visibility state.
function usePollInterval(fastMs, safetyMs, { visible = true, busy = false, keepAlive = false } = {}) {
  const mode = usePushMode()
  const documentVisible = useDocumentVisible()
  if (mode !== 'events') return fastMs
  return keepAlive || busy || (visible && documentVisible) ? safetyMs : null
}

function usePluginEvent(name, handler) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  useEffect(() => {
    retain()
    const listener = payload => { if (handlerRef.current) handlerRef.current(payload) }
    const set = eventListeners.get(name) || new Set()
    set.add(listener)
    eventListeners.set(name, set)
    return () => {
      set.delete(listener)
      if (!set.size) eventListeners.delete(name)
      release()
    }
  }, [name])
}

// While a job runs in event mode, 10 s without any event means push was
// lost: fall back to today's rates until the next event arrives.
function useRunningJobWatch(active) {
  useEffect(() => {
    if (!active) return undefined
    const since = Date.now()
    const timer = setInterval(() => {
      if (push.mode === 'events' && Date.now() - Math.max(push.lastEventAt, since) > PUSH_LOST_AFTER_MS) setPushMode('lost')
    }, 1_000)
    return () => clearInterval(timer)
  }, [active])
}

export { PLUGIN_EVENT_NAMES, PLUGIN_EVENT_PREFIX, PUSH_HELLO_WAIT_MS, PUSH_LOST_AFTER_MS, isEventMode, pushMode, useDocumentVisible, usePluginEvent, usePluginEventsSession, usePollInterval, usePushMode, useRunningJobWatch };
