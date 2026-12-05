'use strict'
// Candidate sandbox for hook-level component harnesses.
//
// The candidate (plugin.js or any ESM bundle of it) is bundled once by esbuild
// with react, react/jsx-runtime and @hermes/plugin-sdk replaced by thin
// delegating shims. Each call of instance(globals) evaluates that bundle in a
// fresh vm context whose global object is `globals`, so the real component
// functions call the harness-provided useState/useRef/jsx/document/
// requestAnimationFrame/... of exactly that harness. Nothing is sliced or
// rewritten: the whole candidate module runs unchanged; only its React/SDK
// dependencies are fakes.
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')
const NM = require('../../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))

const REACT_SHIM = `
const g = globalThis
const call = name => (...args) => {
  const fn = g[name]
  if (typeof fn !== 'function') throw new Error('sandbox: harness does not provide ' + name)
  return fn(...args)
}
export const useState = call('useState')
export const useRef = call('useRef')
export const useCallback = call('useCallback')
export const useEffect = call('useEffect')
export const useLayoutEffect = call('useLayoutEffect')
export const useMemo = call('useMemo')
export const useReducer = call('useReducer')
export const useContext = call('useContext')
export const useId = call('useId')
export const memo = component => component
export const forwardRef = component => component
export const createContext = value => ({ Provider: 'context-provider', Consumer: 'context-consumer', _currentValue: value })
export const createElement = (type, props, ...children) => g.jsx(type, { ...(props || {}), ...(children.length ? { children: children.length === 1 ? children[0] : children } : {}) })
const React = {
  useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useContext, useId,
  memo, forwardRef, createContext, createElement,
  get Fragment() { return (g.React && g.React.Fragment) || 'fragment' }
}
export default React
`
const JSX_SHIM = `
export const jsx = (...args) => globalThis.jsx(...args)
export const jsxs = (...args) => (globalThis.jsxs || globalThis.jsx)(...args)
export const Fragment = 'fragment'
`
// SDK exports delegate to a harness global of the same name when present
// (e.g. Button, Input, CopyButton), else render a plain element.
const SDK_COMPONENTS = ['Badge', 'Button', 'Codicon', 'CopyButton', 'EmptyState', 'GlyphSpinner', 'Input', 'KbdGroup', 'SegmentedControl', 'Select', 'SelectContent', 'SelectItem', 'SelectTrigger', 'SelectValue', 'StatusDot', 'Switch', 'Textarea', 'Tip', 'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuSeparator']
const SDK_SHIM = `
const g = globalThis
const component = name => {
  const fn = props => typeof g[name] === 'function' ? g[name](props) : g.jsx(name.toLowerCase(), props)
  Object.defineProperty(fn, 'name', { value: name })
  return fn
}
${SDK_COMPONENTS.map(name => `export const ${name} = component('${name}')`).join('\n')}
// Project dialog stand-ins (suite-level chooser): render children only while open.
export const Dialog = ({ open, children }) => open ? g.jsx('div', { 'data-slot': 'dialog', children }) : null
const dialogPart = slot => ({ children, className, role, ...rest }) => g.jsx('div', { 'data-slot': slot, className, role, 'data-testid': rest['data-testid'], 'data-decided': rest['data-decided'], children })
export const DialogContent = dialogPart('dialog-content')
export const DialogHeader = dialogPart('dialog-header')
export const DialogTitle = dialogPart('dialog-title')
export const DialogDescription = dialogPart('dialog-description')
export const DialogFooter = dialogPart('dialog-footer')
// Settings primitives (lane w41-settings): plain stand-ins.
export const ListRow = ({ title, description, action, below }) => g.jsx('div', { 'data-slot': 'list-row', children: [title, description, below, action] })
export const ConfirmDialog = () => null
export const atom = value => { const a = { value, subs: new Set(), get: () => a.value, set: v => { a.value = v; a.subs.forEach(f => f()) }, listen: f => { a.subs.add(f); return () => a.subs.delete(f) } }; return a }
export const useValue = a => (a ? a.value : null)
export const useQuery = () => ({ data: undefined, isLoading: false, error: null, refetch: () => {} })
export const relativeTime = () => 'now'
export const cn = (...a) => a.filter(Boolean).join(' ')
export const haptic = () => {}
export const host = { navigate: () => {}, notify: () => {}, notifyError: () => {} }
export const icons = new Proxy({}, { get: () => () => null })
export const PALETTE_AREA = 'palette', ROUTES_AREA = 'routes', SIDEBAR_NAV_AREA = 'sidebar.nav'
export const pluginSettingsHref = (plugin, page) => (typeof window !== 'undefined' && window.__noSettingsHref) ? '' : '/settings?' + new URLSearchParams({ tab: 'plugins', ...(plugin ? { plugin } : {}), ...(page ? { ppage: page } : {}) })
`

function bundleCandidate(file) {
  const target = path.resolve(file)
  if (!fs.existsSync(target)) throw new Error(`candidate not found: ${target}`)
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'film-sandbox-'))
  try {
    const reactDir = path.join(work, 'react')
    fs.mkdirSync(reactDir)
    fs.writeFileSync(path.join(reactDir, 'index.js'), REACT_SHIM)
    fs.writeFileSync(path.join(reactDir, 'jsx-runtime.js'), JSX_SHIM)
    fs.writeFileSync(path.join(work, 'sdk.js'), SDK_SHIM)
    const result = esbuild.buildSync({
      entryPoints: [target],
      bundle: true,
      write: false,
      platform: 'neutral',
      format: 'cjs',
      mainFields: ['module', 'main'],
      alias: { react: reactDir, '@hermes/plugin-sdk': path.join(work, 'sdk.js') },
      logLevel: 'silent'
    })
    return result.outputFiles[0].text
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
}

const BASE_GLOBALS = () => ({
  console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
  URL, URLSearchParams, TextEncoder, TextDecoder, structuredClone, AbortController,
  performance, atob, btoa, crypto: globalThis.crypto
})

// createSandbox(file) -> instance(globals, registerCtx?) -> { hooks, plugin, context }
function createSandbox(file) {
  const script = new vm.Script(`(function (module, exports) {\n${bundleCandidate(file)}\n})`, { filename: 'candidate-sandbox.cjs' })
  return function instance(globals, registerCtx) {
    const context = Object.assign(BASE_GLOBALS(), globals)
    if (!('window' in context)) context.window = {}
    vm.createContext(context)
    const module = { exports: {} }
    script.runInContext(context)(module, module.exports)
    const hooks = module.exports.__filmSuiteTestHooks
    if (!hooks) throw new Error('Candidate must export __filmSuiteTestHooks; no source extraction fallback')
    const plugin = module.exports.default
    if (registerCtx) plugin.register(registerCtx)
    return { hooks, plugin, context }
  }
}

module.exports = { createSandbox, SDK_COMPONENTS }
