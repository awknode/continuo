// Migrated declarations: original text and comments preserved.
import { STORAGE_KEY } from "../util/constants.js";
import { store } from "./runtime.js";


function readStored() {
  try {
    const saved = store ? store.get(STORAGE_KEY, null) : null
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

function readContextStored(project) {
  const state = project && project.shoot && project.shoot.state
  if (state && typeof state === 'object') return { ...state }
  return project ? {} : readStored()
}

const storageGet = (key, fallback) => {
  try {
    return store && typeof store.get === 'function' ? store.get(key, fallback) : fallback
  } catch {
    return fallback
  }
}
const storageSet = (key, value) => {
  try {
    if (store && typeof store.set === 'function') store.set(key, value)
  } catch {
    // Preference only: losing it costs a click, never work.
  }
}

const storageRemove = key => {
  try {
    if (store && typeof store.remove === 'function') store.remove(key)
  } catch {
    // Same as storageSet: best effort.
  }
}

// Lane w21-rel (IMG-210): a write that keeps WORK (an outbox, a draft), never a preference. It answers
// whether this computer holds the value now: false when the host store refused it (quota full, private
// mode, no store) or did not keep it (`check(read-back)` false), so the caller never claims "kept".
const storageKeep = (key, value, check) => {
  try {
    if (!store || typeof store.set !== 'function') return false
    store.set(key, value)
    if (typeof check !== 'function') return true
    return Boolean(check(typeof store.get === 'function' ? store.get(key, null) : null))
  } catch {
    return false
  }
}

export { readContextStored, readStored, storageGet, storageKeep, storageRemove, storageSet };
