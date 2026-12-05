// Float render targets and the separable filters of develop-planes.js on WebGL2, for the develop
// engine's spatial stages. Same primitives, same clamped edges, same pass order as the CPU
// reference (gaussian = three box passes per axis, rows first), so a GPU result equals the CPU one
// to float rounding. Needs EXT_color_buffer_float; without it (or when a target cannot be
// allocated) `ok` is false and the engine keeps the CPU path.
// Texture units from FIRST_UNIT up are the passes' own; the engine's units (0..8) are never rebound.
import { boxRadii } from '../develop-planes.js'

const FIRST_UNIT = 9
// One triangle over the whole target, no vertex attributes (gl_VertexID).
const VS = `#version 300 es
void main() { gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1) * 4 - 1), 0.0, 1.0); }`
export const GPU_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
out vec4 o;
`
const BOX_FS = GPU_HEAD + `uniform sampler2D uIn; uniform ivec2 uDir; uniform int uR; uniform float uInv;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(uIn, 0) - 1;
  vec4 a = vec4(0.0);
  for (int k = -uR; k <= uR; k++) a += texelFetch(uIn, clamp(p + uDir * k, ivec2(0), last), 0);
  o = a * uInv;
}`

export function createGpuKit(gl) {
  const ok = Boolean(gl.getExtension('EXT_color_buffer_float'))
  const fbo = gl.createFramebuffer(), progs = new Map(), owned = new Set()
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
  let vs = null
  const program = fs => {
    let p = progs.get(fs)
    if (p) return p
    vs = vs || compile(gl.VERTEX_SHADER, VS)
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
    const locs = new Map()
    p = { prog, loc: n => { if (!locs.has(n)) locs.set(n, gl.getUniformLocation(prog, n)); return locs.get(n) } }
    progs.set(fs, p)
    return p
  }
  // A float target of w x h, RGBA32F (or `fmt` 'r' R32F, 'rg' RG32F); null when it cannot be
  // allocated or rendered to.
  const FMT = { rgba: gl.RGBA32F, rg: gl.RG32F, r: gl.R32F }
  const target = (w, h, fmt = 'rgba') => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + FIRST_UNIT); gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texStorage2D(gl.TEXTURE_2D, 1, FMT[fmt], w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    if (!complete) { gl.deleteTexture(t); return null }
    owned.add(t)
    return t
  }
  const free = t => { if (t && owned.delete(t)) gl.deleteTexture(t) }
  // One full-target pass of fragment shader `fs`: `ins` {sampler: texture}, `uni` {name: [type, ...values]}
  // (type as in gl.uniform<type>, e.g. '1f', '2i', 'Matrix3fv').
  const run = (fs, ins, uni, out, w, h) => {
    const p = program(fs)
    gl.useProgram(p.prog)
    let u = FIRST_UNIT
    for (const [name, t] of Object.entries(ins)) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.loc(name), u); u++ }
    for (const [name, [type, ...v]] of Object.entries(uni)) gl['uniform' + type](p.loc(name), ...v)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return out
  }
  // develop-planes.js gaussian() of every channel of `src` through the two scratch targets `tmp`
  // (neither may be `src`, unless it is tmp[1]: the first pass reads src and writes tmp[0]).
  // Returns the texture holding the result (`src` itself when sigma is too small to blur).
  const gaussian = (src, tmp, w, h, sigma) => {
    if (Number.isNaN(sigma) || sigma <= 0.3 || !w || !h) return src
    const radii = boxRadii(Math.min(sigma, Math.max(w, h) * 2)).filter(r => r > 0)
    let cur = src, k = 0
    for (const dir of [[1, 0], [0, 1]]) for (const r of radii) cur = run(BOX_FS, { uIn: cur }, { uDir: ['2i', ...dir], uR: ['1i', r], uInv: ['1f', 1 / (2 * r + 1)] }, tmp[k++ % 2], w, h)
    return cur
  }
  // RGBA float pixels of `t` (row 0 = texture row 0, as the CPU planes are laid out).
  const read = (t, w, h) => {
    const out = new Float32Array(w * h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return out
  }
  const done = () => gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  const dispose = () => { for (const t of owned) gl.deleteTexture(t); owned.clear() }
  return { ok, target, free, run, gaussian, read, done, dispose }
}
