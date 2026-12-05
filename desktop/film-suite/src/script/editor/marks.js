// Fountain emphasis on the page while typing (charter decision 3, SCR-011; Beat behaviour):
// `**bold**`, `*italic*`, `_underline_` render at once; their markers, escape backslashes and
// notes `[[…]]` are hidden on every line but the caret's, where they stay editable. A lone `*`
// or `_` stays text (emphasis.js decides, the same rules as the backend and the PDF).
import { EditorView, Decoration, ViewPlugin } from '@codemirror/view'
import { runs, hidden } from './emphasis.js'

const hide = Decoration.replace({})
const MARK = {}
for (const b of [0, 1]) for (const i of [0, 1]) for (const u of [0, 1]) {
  const cls = [b && 'sp-b', i && 'sp-i', u && 'sp-u'].filter(Boolean).join(' ')
  if (cls) MARK[`${b}${i}${u}`] = Decoration.mark({ class: cls, attributes: { 'data-em': cls.replace(/sp-/g, '') } })
}

function build(view) {
  const all = []
  const { state } = view
  const caret = state.doc.lineAt(state.selection.main.head).number
  for (const { from, to } of view.visibleRanges) {
    let pos = from
    while (pos <= to) {
      const line = state.doc.lineAt(pos)
      const text = line.text
      if (/[*_\\[]/.test(text)) {
        const marks = []
        for (const r of runs(text)) {
          const key = `${+r.bold}${+r.italic}${+r.underline}`
          if (MARK[key]) marks.push([line.from + r.from, line.from + r.to, MARK[key]])
        }
        if (line.number !== caret) for (const [a, z] of hidden(text)) marks.push([line.from + a, line.from + z, hide])
        for (const m of marks) all.push(m[2].range(m[0], m[1]))
      }
      pos = line.to + 1
    }
  }
  return Decoration.set(all, true)
}

export const emphasisView = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = build(view) }
  update(u) { if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = build(u.view) }
}, { decorations: v => v.decorations })

export const emphasisTheme = EditorView.theme({
  '.sp-b': { fontWeight: 'bold' },
  '.sp-i': { fontStyle: 'italic' },
  '.sp-u': { textDecoration: 'underline', textUnderlineOffset: '2px' }
})

export const emphasis = [emphasisView, emphasisTheme]
