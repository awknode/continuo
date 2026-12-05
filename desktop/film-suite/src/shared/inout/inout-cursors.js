// GENERATED from ./assets (cur-in.svg, cur-out.svg = the approved E17 cursors, 24 px, hotspot on the bar;
// cur-*-48.png = the same drawn at 48 px for 150 % scaling). checks/inout-range.cjs pins this file to the assets.
const INOUT_CURSOR_SRC = {
  in: { svg: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0Ij48ZyBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgcGFpbnQtb3JkZXI9InN0cm9rZSI+PHJlY3QgeD0iNyIgeT0iMyIgd2lkdGg9IjIiIGhlaWdodD0iMTgiIGZpbGw9IiMwMDAiLz48cGF0aCBkPSJNMTkgNi41IDEwIDEyIDE5IDE3LjVaIiBmaWxsPSIjMDAwIi8+PC9nPjwvc3ZnPg==', png48: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACNElEQVR4nOyYO27CQBRFHyhS0rAHshAQlNBDG0wPPaKIK+hhAe5hAZSRoIcaUeCOBdCEypk7GUsGGWwP8zGSjzTyD5v7/H4zLtOLU6YXpzDANpkNCILgO4jnF9fIMCXKCJQ+uHwplUofZJA3koQJvToWdr2TYYoktk1hgG1yZ4Ao00cxGkm/ly6jd6oQzmd+pri/yjYeG43IaZ897vPRfdY9AOGiAR7ZaBwOB+p2u+HlatL90n1ABUx4j/7fOmc6ndJ4PKbHvfIaKwbchstqteLCd7sdZcV4CEXD5XQ6Ub/fp3a7LSUeGPOAqCg/4fF8Pudv/Xw+0zNo94BIUgjn4jebDdXrdRoOh0+LB1oNiIYLxEI0xMMIVWgJIREuSNIqjj3P4+GCmFeNcgOYeAjvYR+JCeGoMrpQ3onDfQhHXZclbWdX7oHlcsnFo6OaoJiN3tLpdGi/39NoNCIT6PCAi7CdTCa03W6p1WqRTrRMp8VcB40LW6kymjaJteQA+0+fbZpsuDh2HIeH1WAwINVoX9AIb6Aj93CMLgxvJHVjqx6IAm+w4bBdDL9Wq9F6vabZbEaVSoWexeiSUnjji0RoISfgDeRIzG8Tn8evU0ZUrInTLGhyE0JxiLAKk9xHqUXJRenN+k3A+leJ27DCFATeWCwWqZ6X988q+QyhOETvQKVy2fDFaCbeRxnR5QFZitmobQoDbCO9pLzz/fJChpHxgHvnPMTLr+IlMVrydFAksW1e3oA/AAAA///oYAeYAAAABklEQVQDAKTMV9XvnWfQAAAAAElFTkSuQmCC', x: 8, y: 12 },
  out: { svg: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0Ij48ZyBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgcGFpbnQtb3JkZXI9InN0cm9rZSI+PHBhdGggZD0iTTUgNi41IDE0IDEyIDUgMTcuNVoiIGZpbGw9IiMwMDAiLz48cmVjdCB4PSIxNSIgeT0iMyIgd2lkdGg9IjIiIGhlaWdodD0iMTgiIGZpbGw9IiMwMDAiLz48L2c+PC9zdmc+', png48: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACKUlEQVR4nOyZsW7CMBCG/6BK7cIDsNEBMfMAoDDCDnvYYWcqHSBvQenMzgoSO8yIod54AJYypb6QlJQmEAcnTqR8kku5oOjO/93lDAVknAIyTh6AahIPwLKsN8ufb7oGQTQkDHl64/JJ07QXCPAERXBH/7x34nqGIHkNqCYPQDV3A+DFpfP15SzhNhc3d9sod3rJX3SPifFl8C6yQgTcNhrQhcgu1NrDpJBOf7rdLvb7Pf1b5muZFjXCKPC7Y7TG4zGGw6F7mfE14/Z3hES2AkIBuNRqNTuQVqvlmhhfTf4ZFuV+jh2OXXoK/WO73aLdbqPX6+FwOJCpDEVpFUkBL8Vi0Vaj3++7JoYbaZWKFPKjXq/bgdCrwwrnbsXC3C/RFPJjvV6j0WhgMBjgeDySSUcCaSVNAS+lUslWwzAM18TgPDtSq4AXKmwqcCp0KnhcivwDkolFgWvouUGKeO+RagWuMU0T1WoV8/kcssn8NJrIkdIvhWQRqwI0amw2G0wmE9f5FSQTSwDURqfTKRaLhT034TIrNSEZ6QHQSLHb7bzPgBF3/DXq+eEe0mog7Cghm4cDCBjmjLh2/JqHUojShNLF43ys6eJHJAUeOdDIRkgBaoXUEqk1Os4zXHadQQGhFeh0OvauVyoV1zQSOQvHRea/VgmjwCfO4zAxS8Oue1H2+0Cmxuk4yQNQTX6giUrAb30nCKJCgVGAnZw3IUjibVQ2eRGrJvMB/AAAAP//RGa8NgAAAAZJREFUAwCi1h1wd23uQgAAAABJRU5ErkJggg==', x: 16, y: 12 }
}

/** CSS cursor value: the 24 px SVG with a 48 px image-set variant, hotspot on the bar, double arrow as fallback. */
function inoutCursor(handle) {
  const c = INOUT_CURSOR_SRC[handle === 'out' ? 'out' : 'in']
  return `url("${c.svg}") ${c.x} ${c.y}, ew-resize`
}
function inoutCursorSet(handle) {
  const c = INOUT_CURSOR_SRC[handle === 'out' ? 'out' : 'in']
  return `image-set(url("${c.svg}") 1x, url("${c.png48}") 2x) ${c.x} ${c.y}, ew-resize`
}

export { INOUT_CURSOR_SRC, inoutCursor, inoutCursorSet }
