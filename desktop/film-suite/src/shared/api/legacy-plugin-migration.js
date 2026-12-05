// F6: host storage is scoped as hermes.plugin.<id>.<key> (SDK plugin.ts).
// Copy all raw values, including unknown future keys; never remove legacy data
// or overwrite a value already owned by the new plugin. Session context's
// hermes.film-suite.shoot-context/v1 key is already model-neutral and unchanged.
const LEGACY_PREFIX = 'hermes.plugin.flux3-console.'
const CURRENT_PREFIX = 'hermes.plugin.film-suite.'
const MIGRATION_MARKER = 'hermes.migrations.film-suite.storage/v1'

function migrateStorage(storage) {
  if (!storage) return
  try {
    if (storage.getItem(MIGRATION_MARKER) === 'complete') return
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
      .filter(key => key && key.startsWith(LEGACY_PREFIX))
    for (const key of keys) {
      const target = CURRENT_PREFIX + key.slice(LEGACY_PREFIX.length)
      if (storage.getItem(target) !== null) continue
      const raw = storage.getItem(key)
      if (raw !== null) storage.setItem(target, raw)
    }
    if (keys.length) storage.setItem(MIGRATION_MARKER, 'complete')
  } catch {
    // Quota/privacy failure is retryable; scopedStore also reads the old bytes.
  }
}

function migratePluginStorage() {
  if (typeof window === 'undefined') return
  for (const name of ['localStorage', 'sessionStorage']) {
    try { migrateStorage(window[name]) } catch { /* unavailable browser store */ }
  }
}

function scopedStore(current) {
  return {
    get(key, fallback) {
      const missing = {}
      const value = current.get(key, missing)
      if (value !== missing) return value
      try {
        if (window.localStorage.getItem(MIGRATION_MARKER) === 'complete') return fallback
        const raw = window.localStorage.getItem(LEGACY_PREFIX + key)
        return raw === null ? fallback : JSON.parse(raw)
      } catch { return fallback }
    },
    set: (key, value) => current.set(key, value),
    remove: key => current.remove(key)
  }
}

function isPreparedPath(path) {
  return /[\\/](?:film-suite|flux3-console)[\\/]prepared[\\/]/i.test(path || '')
}

export { migrateStorage, migratePluginStorage, scopedStore, isPreparedPath };
