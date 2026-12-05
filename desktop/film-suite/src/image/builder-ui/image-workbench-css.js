// Migrated declarations: original text and comments preserved.
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { IMAGE_SEGMENT_TONE, formatStrength, imageAxisLabel, imageGroupLabel, loraInitials } from "../builder-model/status-poll-limit.js";
import { relativeTime } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// Scoped styles for the workbench. Geometry lives here, not in utility
// classes: the plugin class pipeline drops arbitrary geometry utilities.
const IMAGE_WORKBENCH_CSS = `
.iwb{display:flex;flex-direction:column;height:100%;min-height:0;font-size:var(--fw-fs-meta,.6875rem);line-height:1.45;color:var(--ui-text-secondary)}
.iwb *{box-sizing:border-box}
.iwb-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;padding:10px 12px 14px;display:flex;flex-direction:column;gap:10px}
.iwb-top{display:flex;align-items:center;gap:6px;min-width:0}
.iwb-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;border:1px solid var(--fw-line);border-radius:3px;padding:1px 6px;font-size:var(--fw-fs-meta,.6875rem);line-height:15px;color:var(--ui-text-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.iwb-chip.is-value{border-color:color-mix(in srgb,var(--ui-accent) 45%,transparent);color:var(--ui-text-primary);background:color-mix(in srgb,var(--ui-accent) 10%,transparent)}
.iwb-grow{flex:1 1 auto;min-width:0}
.iwb-label{font-size:var(--fw-fs-meta,.6875rem);font-weight:500;letter-spacing:.09em;text-transform:uppercase;color:var(--ui-text-quaternary);white-space:nowrap}
.iwb-hint{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.iwb-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.iwb-row{display:flex;align-items:center;gap:6px;min-width:0;min-height:18px}
.iwb-axis{display:flex;flex-direction:column;gap:5px;min-width:0;padding-top:8px;border-top:1px solid var(--fw-line)}
.iwb-count{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-tertiary);font-variant-numeric:tabular-nums}
.iwb-arrow{display:inline-flex;align-items:center;justify-content:center;width:20px;height:18px;padding:0;border:1px solid var(--fw-line);border-radius:3px;background:transparent;color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem);line-height:1;cursor:pointer}
.iwb-arrow:hover:not(:disabled){color:var(--ui-text-primary);border-color:var(--fw-line-strong)}
.iwb-arrow:disabled{opacity:.3;cursor:default}
.iwb-strip{display:flex;gap:6px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scroll-padding-left:2px;padding:2px 2px 4px;scrollbar-width:thin}
.iwb-strip::-webkit-scrollbar{height:4px}
.iwb-strip::-webkit-scrollbar-thumb{background:var(--fw-line);border-radius:2px}
.iwb-strip[data-fade=right]{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent)}
.iwb-strip[data-fade=left]{-webkit-mask-image:linear-gradient(to left,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(to left,#000 calc(100% - 56px),transparent)}
.iwb-strip[data-fade=both]{-webkit-mask-image:linear-gradient(to right,transparent,#000 40px,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(to right,transparent,#000 40px,#000 calc(100% - 56px),transparent)}
.iwb-tile{flex:0 0 80px;width:80px;display:flex;flex-direction:column;gap:3px;padding:0;border:0;background:transparent;text-align:left;cursor:pointer;scroll-snap-align:start;color:var(--ui-text-secondary);border-radius:0;outline:none}
.iwb-thumb{position:relative;display:flex;align-items:center;justify-content:center;width:80px;height:80px;border-radius:0;overflow:hidden;background:var(--fw-track,#1d2023);box-shadow:inset 0 0 0 1px var(--fw-line)}
.iwb-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.iwb-tile:hover .iwb-thumb{box-shadow:inset 0 0 0 1px var(--fw-line-strong)}
.iwb-tile[aria-pressed=true] .iwb-thumb{box-shadow:0 0 0 2px var(--fw-pick,var(--ui-base))}
.iwb-tile:focus-visible .iwb-thumb{box-shadow:0 0 0 2px var(--ui-accent),0 0 0 4px color-mix(in srgb,var(--ui-accent) 35%,transparent)}
.iwb-check{position:absolute;top:4px;right:4px;width:16px;height:16px;border-radius:50%;background:var(--ui-accent);color:#141618;font-size:var(--fw-fs-meta,.6875rem);font-weight:700;line-height:16px;text-align:center;box-shadow:0 1px 3px #0008}
.iwb-cap{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:var(--fw-fs-meta,.6875rem);line-height:13px;min-height:26px;padding:0 1px;-webkit-hyphens:auto;hyphens:auto;overflow-wrap:break-word;color:var(--ui-text-secondary)}
.iwb-tile[aria-pressed=true] .iwb-cap{color:var(--ui-text-primary);font-weight:500}
.iwb-sub{font-size:var(--fw-fs-meta,.6875rem);line-height:12px;padding:0 1px;color:var(--ui-text-quaternary);font-variant-numeric:tabular-nums}
.iwb-none{width:26px;height:26px;border-radius:50%;border:1.5px solid var(--ui-text-quaternary);position:relative}
.iwb-none:after{content:'';position:absolute;left:50%;top:-2px;bottom:-2px;width:1.5px;background:var(--ui-text-quaternary);transform:translateX(-50%) rotate(45deg)}
.iwb-initials{font-size:var(--fw-fs,.75rem);font-weight:600;letter-spacing:.04em;color:var(--ui-text-tertiary)}
.iwb-card{display:flex;flex-direction:column;gap:6px;min-width:0;padding:8px 10px 10px;border:1px solid var(--fw-line);border-radius:4px;background:var(--fw-hover,transparent)}
.iwb-prompt{position:relative;max-height:180px;overflow-y:auto;font-size:var(--fw-fs-meta,.6875rem);line-height:18px;color:var(--ui-text-secondary);white-space:pre-wrap;overflow-wrap:break-word;padding-right:4px}
.iwb-prompt.is-open{max-height:none}
.iwb-prompt[data-more=true]{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 40px),transparent calc(100% - 4px));mask-image:linear-gradient(to bottom,#000 calc(100% - 40px),transparent calc(100% - 4px))}
.iwb-seg{border-radius:2px;transition:background-color .12s,color .12s;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.iwb-seg[data-axis=intent]{color:var(--ui-text-primary)}
.iwb-seg.is-lit{color:var(--ui-text-primary);background:color-mix(in srgb,var(--seg) 30%,transparent);box-shadow:inset 0 -1px 0 color-mix(in srgb,var(--seg) 70%,transparent)}
.iwb-prompt.has-lit{border-left:2px solid var(--lit);padding-left:8px}
.iwb-legend{display:flex;flex-wrap:wrap;gap:4px}
.iwb-key{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border:1px solid var(--fw-line);border-radius:2px;background:transparent;color:var(--ui-text-tertiary);font-size:var(--fw-fs-meta,.6875rem);cursor:default}
.iwb-key:hover,.iwb-key:focus-visible,.iwb-key.is-lit{color:var(--ui-text-primary);border-color:var(--seg);outline:none}
.iwb-key i{width:7px;height:7px;border-radius:50%;background:var(--seg);flex:0 0 auto}
.iwb-omit{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-quaternary)}
.iwb-omit b{font-weight:500;color:var(--ui-text-tertiary)}
.iwb-warn{display:flex;gap:6px;align-items:flex-start;padding:5px 8px;border-radius:3px;border-left:2px solid var(--ui-yellow,#c08532);background:color-mix(in srgb,var(--ui-yellow,#c08532) 10%,transparent);color:var(--ui-text-primary);font-size:var(--fw-fs-meta,.6875rem)}
.iwb-note{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-quaternary)}
.iwb-note.is-accent{color:var(--ui-accent)}
.iwb-bar{flex:0 0 auto;position:relative;z-index:1;display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--fw-line);box-shadow:0 -8px 14px -8px #0009;background:var(--ui-bg-chrome,var(--ui-bg-elevated,#17191b))}
.iwb-seed{display:flex;align-items:center;gap:5px;font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-tertiary)}
.iwb-info{padding:5px 8px;border-radius:3px;border-left:2px solid var(--fw-line-strong);background:var(--fw-hover,#ffffff08);color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem)}
.iwb-info b{font-weight:500;color:var(--ui-text-primary)}
.iwb-sampling{flex:0 0 auto;margin:0 12px;border:1px solid var(--fw-line);border-radius:4px;background:var(--fw-row-sel);max-height:45vh;overflow:auto}
.iwb-sampling summary{cursor:pointer;padding:6px 9px;font-weight:600;color:var(--ui-text-primary)}
.iwb-sampling-grid{padding:7px 9px;display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}
.iwb-sampling-grid label{display:flex;flex-direction:column;gap:3px;min-width:0;color:var(--ui-text-tertiary)}
.iwb-sampling-grid input,.iwb-sampling-grid select{width:100%;min-width:0;height:27px;border:1px solid var(--fw-line-strong);border-radius:3px;background:var(--fw-row-sel);color:var(--ui-text-primary);padding:3px 5px}
.iwb-lora-control{grid-column:1/-1;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.iwb-lora-control input{max-width:84px}
.iwb-sampling-grid .iwb-lora-control{flex-direction:row;align-items:center;gap:8px}
.iwb-lora-control input[type=range]{flex:1 1 130px;max-width:180px}
.iwb-lora-control input[type=number]{flex:0 0 65px;max-width:65px}
.iwb-sampling-grid label[style*="grid-column"] input{width:100%}
.iwb-sampling-note{grid-column:1/-1;color:var(--ui-text-quaternary)}
.iwb-issue{flex:0 0 auto;padding:6px 12px;border-top:1px solid var(--fw-line);font-size:var(--fw-fs-meta,.6875rem)}
.iwb-vary{display:flex;flex-direction:column;gap:7px;min-width:0}
.iwb-vary-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.iwb-vary select,.iwb-vary-values{height:24px;min-width:0;border:1px solid var(--fw-line-strong);border-radius:3px;background:var(--fw-row-sel,#1f2225);color:var(--ui-text-primary);padding:2px 6px;font:inherit;font-size:var(--fw-fs-meta,.6875rem)}
.iwb-vary-values{flex:1 1 160px;font-variant-numeric:tabular-nums}
.iwb-choices{display:flex;flex-wrap:wrap;gap:4px;max-height:96px;overflow-y:auto;padding:1px}
.iwb-choice{display:inline-flex;align-items:center;height:20px;padding:0 8px;border:1px solid var(--fw-line);border-radius:2px;background:transparent;color:var(--ui-text-tertiary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);cursor:pointer;white-space:nowrap}
.iwb-choice:hover{color:var(--ui-text-primary);border-color:var(--fw-line-strong)}
.iwb-choice[aria-pressed=true]{color:var(--ui-text-primary);background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.iwb-choice:disabled{opacity:.35;cursor:default}
.iwb-choice.is-value:disabled{opacity:1}
.iwb-choice{gap:5px}
.iwb-current{font-size:var(--fw-fs-meta,.6875rem);font-weight:600;letter-spacing:.05em;text-transform:uppercase;padding:0 3px;border-radius:2px;border:1px solid var(--ui-text-tertiary);color:var(--ui-text-secondary);line-height:11px}
.iwb-chip-state{display:inline-flex;align-items:center;color:var(--ui-accent);font-size:var(--fw-fs-meta,.6875rem)}
.iwb-choice[data-state=failed] .iwb-chip-state{color:var(--ui-red,#e75e78)}
.iwb-frozen{font-size:var(--fw-fs-meta,.6875rem);line-height:14px;color:var(--ui-text-quaternary);overflow-wrap:anywhere}
.iwb-frozen b{font-weight:500;color:var(--ui-text-tertiary)}
.iwb-diff{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
.iwb-diff b{font-weight:600;color:var(--ui-accent)}
.iwb-diff.is-mixed b{color:var(--ui-yellow,#c08532)}
.iwb-grid{display:grid;gap:8px;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr))}
.iwb-cell{display:flex;flex-direction:column;gap:4px;min-width:0}
.iwb-cell-pic{position:relative;display:flex;align-items:center;justify-content:center;width:100%;aspect-ratio:1/1;padding:0;border:0;border-radius:0;overflow:hidden;background:var(--fw-track,#1d2023);box-shadow:inset 0 0 0 1px var(--fw-line);color:var(--ui-text-quaternary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);cursor:pointer;outline:none}
.iwb-cell-pic img{width:100%;height:100%;object-fit:cover;display:block}
.iwb-cell-pic:disabled{cursor:default}
.iwb-cell-pic:focus-visible{box-shadow:0 0 0 2px var(--ui-accent),0 0 0 4px color-mix(in srgb,var(--ui-accent) 35%,transparent)}
.iwb-cell-pic[data-state=running]{box-shadow:inset 0 0 0 1px var(--ui-accent)}
.iwb-cell-wait{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.iwb-cell-wait>:first-child{font-size:18px;color:var(--ui-accent)}
.iwb-cell-foot{display:flex;align-items:center;gap:6px;min-width:0;min-height:22px}
.iwb-cell-label{flex:0 1 auto;min-width:0;color:var(--ui-accent);font-weight:600;font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.iwb-cell-state{flex:0 0 auto;font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-tertiary);white-space:nowrap;font-variant-numeric:tabular-nums}
.iwb-cell-state[data-state=failed]{color:var(--ui-red,#e75e78)}
.iwb-cell-msg{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-red,#e75e78);overflow-wrap:anywhere}
.iwb-cell-keep{flex:0 0 auto;height:20px;padding:0 7px;border:1px solid var(--fw-line);border-radius:3px;background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);cursor:pointer}
.iwb-cell-keep:hover:not(:disabled){color:var(--ui-text-primary);border-color:var(--fw-line-strong)}
.iwb-cell-keep:disabled{opacity:.4;cursor:default}
.iwb-cell-keep.is-kept:disabled{opacity:1;color:var(--ui-text-primary);background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.iwb-cell.is-current .iwb-cell-pic{box-shadow:inset 0 0 0 2px var(--ui-text-secondary)}
.iwb-cell.is-current .iwb-cell-pic:focus-visible{box-shadow:0 0 0 2px var(--ui-accent),0 0 0 4px color-mix(in srgb,var(--ui-accent) 35%,transparent)}
.iwb-restore{display:flex;flex-direction:column;gap:2px}
.iwb-restore .iwb-missing{color:var(--ui-yellow,#c08532);font-weight:500}
.iwb-agent{min-width:0;max-width:70%;font-size:var(--fw-fs-meta,.6875rem);line-height:15px;padding:1px 6px;border-radius:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ui-text-primary);background:color-mix(in srgb,var(--ui-accent) 16%,transparent);border:1px solid color-mix(in srgb,var(--ui-accent) 45%,transparent);animation:iwb-agent-fade 4.5s ease-in forwards}
.iwb-agent.is-refused{background:color-mix(in srgb,var(--ui-yellow,#c08532) 12%,transparent);border-color:color-mix(in srgb,var(--ui-yellow,#c08532) 45%,transparent)}
@keyframes iwb-agent-fade{0%,70%{opacity:1}100%{opacity:0}}
`

// One horizontal strip of image tiles for one axis. Left-aligned with tile
// snapping so the first visible tile is never cut; edge fades plus arrow
// buttons say there is more. Arrow keys move within the strip, Enter picks.
function BuilderStrip({ axis, title, options, isSelected, onPick, value, labelOf = option => option.label, showValue = true }) {
  const stripRef = useRef(null)
  const [fade, setFade] = useState('none')
  const measure = useCallback(() => {
    const strip = stripRef.current
    if (!strip) return
    const left = strip.scrollLeft > 2
    const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2
    setFade(left && right ? 'both' : left ? 'left' : right ? 'right' : 'none')
  }, [])
  const selectedKey = (options.find(option => isSelected(option.key)) || {}).key
  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return undefined
    const tile = selectedKey ? strip.querySelector(`[data-option-key="${CSS.escape(selectedKey)}"]`) : null
    if (tile) {
      const start = tile.offsetLeft - strip.offsetLeft
      if (start < strip.scrollLeft || start + tile.offsetWidth > strip.scrollLeft + strip.clientWidth) {
        strip.scrollLeft = Math.max(0, start - 2)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [selectedKey, measure, options.length])
  const page = direction => {
    const strip = stripRef.current
    if (strip) strip.scrollBy({ left: direction * Math.max(82, strip.clientWidth - 82), behavior: 'smooth' })
  }
  const focusKey = selectedKey || (options[0] && options[0].key)
  return jsxs('section', {
    className: 'iwb-axis',
    'data-builder-axis': axis,
    children: [
      jsxs('div', { className: 'iwb-row', children: [
        jsx('span', { className: 'iwb-label', children: title }, 'label'),
        showValue ? jsx('span', { className: 'iwb-chip is-value', 'data-axis-value': axis, title: value, children: value }, 'value') : null,
        jsx('span', { className: 'iwb-grow' }, 'grow'),
        jsx('span', { className: 'iwb-count', children: String(options.length) }, 'count'),
        jsx('button', { type: 'button', className: 'iwb-arrow', 'aria-label': `Scroll ${title} left`, disabled: fade === 'none' || fade === 'right', onClick: () => page(-1), children: '‹' }, 'prev'),
        jsx('button', { type: 'button', className: 'iwb-arrow', 'aria-label': `Scroll ${title} right`, disabled: fade === 'none' || fade === 'left', onClick: () => page(1), children: '›' }, 'next')
      ] }, 'head'),
      jsx('div', {
        ref: stripRef,
        className: 'iwb-strip',
        role: 'group',
        'aria-label': title,
        'data-fade': fade,
        onScroll: measure,
        children: options.map(option => {
          const selected = isSelected(option.key)
          const neutral = option.neutral || option.key === 'none' || option.key === 'free'
          const tooltip = labelOf(option) + (option.group && !neutral ? ' — ' + imageGroupLabel(option) : '') + (option.strength !== undefined && !neutral ? ` · default strength ${formatStrength(option.strength)}` : '')
          return jsxs('button', {
            type: 'button',
            className: 'iwb-tile',
            'data-axis': axis,
            'data-option-key': option.key,
            'data-neutral': neutral ? 'true' : undefined,
            'aria-pressed': selected,
            tabIndex: option.key === focusKey ? 0 : -1,
            title: tooltip,
            onClick: () => onPick(option.key),
            onKeyDown: event => {
              const keys = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }
              if (!(event.key in keys) || event.ctrlKey || event.metaKey) return
              event.preventDefault()
              const buttons = [...event.currentTarget.parentElement.querySelectorAll('button.iwb-tile')]
              const index = buttons.indexOf(event.currentTarget)
              const step = keys[event.key]
              const next = step === -Infinity ? 0 : step === Infinity ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, index + step))
              const target = buttons[next]
              if (target) { target.focus(); target.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
            },
            children: [
              jsxs('span', { className: 'iwb-thumb', children: [
                neutral
                  ? jsx('span', { className: 'iwb-none', 'aria-hidden': 'true' }, 'none')
                  : option.thumb_data_url
                    ? jsx('img', { src: option.thumb_data_url, alt: '', draggable: false }, 'img')
                    : jsx('span', { className: 'iwb-initials', 'aria-hidden': 'true', children: loraInitials(option.label) }, 'initials'),
                selected ? jsx('span', { className: 'iwb-check', 'aria-hidden': 'true', children: '✓' }, 'check') : null
              ] }, 'thumb'),
              // Keep a trailing short token ("Block E") on the line before it.
              jsx('span', { className: 'iwb-cap', lang: labelOf(option) === option.label ? 'de' : 'en', children: neutral ? 'None' : labelOf(option).replace(/ (\S{1,2})$/, '\u00a0$1') }, 'cap'),
              neutral && labelOf(option) !== 'None'
                ? jsx('span', { className: 'iwb-sub', children: labelOf(option) }, 'sub')
                : option.strength !== undefined && !neutral ? jsx('span', { className: 'iwb-sub', children: '@ ' + formatStrength(option.strength) }, 'sub') : (axis === 'lora' ? jsx('span', { className: 'iwb-sub', children: '\u00a0' }, 'sub') : null)
            ]
          }, axis + ':' + option.key)
        })
      }, 'strip')
    ]
  })
}

// The compiled prompt, read-only. Each segment knows which axis wrote it;
// hovering a segment or a legend key tints every segment of that axis.
function CompiledPromptView({ segments, lit, onLight }) {
  const boxRef = useRef(null)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState(false)
  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    setMore(box.scrollHeight - box.scrollTop - box.clientHeight > 2)
  }, [])
  const overflowing = () => boxRef.current && boxRef.current.scrollHeight > boxRef.current.clientHeight + 2
  const [canOpen, setCanOpen] = useState(false)
  useEffect(() => {
    measure()
    setCanOpen(open || Boolean(overflowing()))
  }, [segments, open, measure])
  // A lit axis hidden below the fold scrolls into view inside the box.
  useEffect(() => {
    const box = boxRef.current
    const first = box && lit ? box.querySelector('.iwb-seg.is-lit') : null
    if (!first) return
    const top = first.offsetTop - box.offsetTop
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 36) box.scrollTop = Math.max(0, top - 4)
  }, [lit])
  return jsxs('div', { className: 'iwb-field', children: [
    jsx('div', {
      ref: boxRef,
      className: 'iwb-prompt' + (open ? ' is-open' : '') + (lit ? ' has-lit' : ''),
      style: lit ? { '--lit': IMAGE_SEGMENT_TONE[lit] } : undefined,
      'data-testid': 'compiled-prompt',
      'data-more': more && !open ? 'true' : 'false',
      onScroll: measure,
      children: segments.length ? segments.map((segment, index) => jsx('span', {
        className: 'iwb-seg' + (lit === segment.axis ? ' is-lit' : ''),
        'data-axis': segment.axis,
        style: { '--seg': IMAGE_SEGMENT_TONE[segment.axis] },
        title: segment.axis === 'intent' ? 'Kept from your intent' : 'Added by ' + imageAxisLabel(segment.axis),
        onMouseEnter: () => onLight(segment.axis),
        onMouseLeave: () => onLight(''),
        children: segment.text
      }, segment.axis + ':' + index)) : null
    }, 'box'),
    canOpen ? jsxs('div', { className: 'iwb-row', children: [
      jsx('span', { className: 'iwb-grow' }, 'grow'),
      jsx('button', { type: 'button', className: 'iwb-key', style: { '--seg': 'var(--fw-line-strong)', cursor: 'pointer' }, onClick: () => setOpen(value => !value), children: open ? 'Collapse' : 'Show full prompt' }, 'toggle')
    ] }, 'more') : null
  ] })
}

// Backend stamps are ISO strings; the SDK's relativeTime takes epoch ms and
// throws a RangeError (whole pane crashes) on anything non-finite.
function savedAgo(savedAt) {
  const ms = typeof savedAt === 'number' ? savedAt : Date.parse(savedAt || '')
  return Number.isFinite(ms) ? relativeTime(ms) : ''
}

export { BuilderStrip, CompiledPromptView, IMAGE_WORKBENCH_CSS, savedAgo };
