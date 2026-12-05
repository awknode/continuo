// The mask components the GPU draws (Edit > Masks): brush strokes painted as dabs into a float
// texture at the plane's size (the engine asks at picture resolution), and the range masks
// (luminance, colour, depth) evaluated per pixel from the picture. One small WebGL2 context serves
// every caller (engine, overlay, list preview); each plane is read back as a Float32Array (row 0 at
// the top) so masks.js combines it with the other components exactly like a vector shape.
// Formulas: LightCraft 0da998f masks.rs (dab profile 565-573, flow/density 575-579, erase 683-685,
// luminance 211-218, colour range in OkLab 219-230 / 417-430).
import { LUMA_2020, REC2020_TO_SRGB, SRGB_TO_2020, glslMat3 } from './develop-math.js'

const DABS_MAX = 400000
const SM = 'float sm(float a, float b, float x) { float t = clamp((x - a) / max(b - a, 1e-6), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }'
// Picture px (row 0 at the top) to clip space with row 0 at the framebuffer's bottom, so readPixels
// returns the plane top row first without a flip.
const VS_DAB = `#version 300 es
in vec2 aCorner; in vec2 aDab;
uniform vec2 uSize; uniform float uR;
out vec2 vD;
void main() { vD = aCorner * (uR + 1.0); vec2 p = aDab + vD; gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0); }`
const FS_DAB = `#version 300 es
precision highp float;
in vec2 vD; uniform float uR, uHard, uFlow; out vec4 o;
${SM}
void main() { float d = length(vD); float a = d <= uHard ? 1.0 : 1.0 - sm(uHard, uR, d); o = vec4(a * uFlow, 0.0, 0.0, 1.0); }`
const VS_FULL = `#version 300 es
in vec2 aCorner; void main() { gl_Position = vec4(aCorner, 0.0, 1.0); }`
const FS_CAP = `#version 300 es
precision highp float;
uniform highp sampler2D uS; uniform float uDensity; out vec4 o;
void main() { o = vec4(min(texelFetch(uS, ivec2(gl_FragCoord.xy), 0).r, uDensity), 0.0, 0.0, 1.0); }`
// Range masks. The picture is read like the develop engine reads it: sRGB decoded, into linear
// Rec.2020 (the working space), white balance, global exposure.
const FS_RANGE = `#version 300 es
precision highp float;
uniform highp sampler2D uSrc, uDepth; uniform vec2 uOut; uniform int uKind, uN; uniform mat3 uWb; uniform float uGain, uTol;
uniform vec4 uBand; uniform vec3 uLab[5]; out vec4 o;
const mat3 SRGB_TO_WORK = ${glslMat3(SRGB_TO_2020)}, WORK_TO_SRGB = ${glslMat3(REC2020_TO_SRGB)};
const vec3 LUMA = vec3(${LUMA_2020.join(', ')});
${SM}
vec3 dec(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v)); }
vec3 oklab(vec3 c) {
  vec3 lms = vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  lms = pow(max(lms, vec3(0.0)), vec3(1.0 / 3.0));
  return vec3(dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)), dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
float band(float v) { return sm(uBand.x - uBand.z, uBand.x, v) * (1.0 - sm(uBand.y, uBand.y + uBand.w, v)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  float a = 0.0;
  if (uKind == 2) a = band(1.0 - texture(uDepth, uv).r);
  else {
    vec3 c = uWb * (SRGB_TO_WORK * dec(texture(uSrc, uv).rgb)) * uGain;
    if (uKind == 0) a = band(pow(clamp(dot(c, LUMA), 0.0, 1.0), 1.0 / 3.0));
    else {
      vec3 s = max(WORK_TO_SRGB * c, vec3(0.0)); vec3 lab = oklab(s / (1.0 + s));
      float d = 1e9;
      for (int i = 0; i < 5; i++) { if (i >= uN) break; vec3 e = lab - uLab[i]; d = min(d, sqrt(e.y * e.y + e.z * e.z + 0.25 * e.x * e.x)); }
      a = uN > 0 ? 1.0 - sm(uTol * 0.5, uTol, d) : 0.0;
    }
  }
  o = vec4(a, 0.0, 0.0, 1.0);
}`

// The same colour math on the CPU (samples become uniforms): working-space colour -> OkLab.
export function maskOkLab(work) {
  const s = REC2020_TO_SRGB.map(r => { const v = Math.max(r[0] * work[0] + r[1] * work[1] + r[2] * work[2], 0); return v / (1 + v) })
  const l = Math.cbrt(Math.max(0, 0.4122214708 * s[0] + 0.5363325363 * s[1] + 0.0514459929 * s[2])), m = Math.cbrt(Math.max(0, 0.2119034982 * s[0] + 0.6806995451 * s[1] + 0.1073969566 * s[2])), q = Math.cbrt(Math.max(0, 0.0883024619 * s[0] + 0.2817188376 * s[1] + 0.6299787005 * s[2]))
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * q, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * q, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * q]
}

// Dab centres of one stroke at w x h (picture px): every max(r/4, 0.5) px along the path.
export function maskDabs(stroke, w, h) {
  const L = Math.max(w, h), r = Math.max(stroke.size / 400 * L, 0.5), step = Math.max(r / 4, 0.5)
  const pts = stroke.points.map(p => [p[0] * w, p[1] * h]), out = [pts[0][0], pts[0][1]]
  let carry = 0
  for (let i = 1; i < pts.length && out.length < DABS_MAX * 2; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], len = Math.hypot(x1 - x0, y1 - y0)
    let t = step - carry
    while (t <= len && out.length < DABS_MAX * 2) { out.push(x0 + (x1 - x0) * t / len, y0 + (y1 - y0) * t / len); t += step }
    carry = len - (t - step)
  }
  return { r, hard: r * (1 - stroke.feather / 100), dabs: new Float32Array(out) }
}

let G = null
function gpu() {
  if (G) return G.gl ? G : null
  G = { gl: null }
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false })
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null
    const fmt = gl.getExtension('EXT_float_blend') ? gl.R32F : gl.R16F
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
    const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'aCorner'); gl.bindAttribLocation(p, 1, 'aDab'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p }
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const dabBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dabBuf); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1)
    const target = () => { const t = gl.createTexture(), f = gl.createFramebuffer(); return { t, f, w: 0, h: 0 } }
    G = { gl, canvas, fmt, pDab: prog(VS_DAB, FS_DAB), pCap: prog(VS_FULL, FS_CAP), pRange: prog(VS_FULL, FS_RANGE), dabBuf, acc: target(), stroke: target(), src: { t: gl.createTexture(), rgba: null }, depth: { t: gl.createTexture(), a: null } }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    return G
  } catch { G = { gl: null }; return null }
}
const sizeTarget = (g, T, w, h) => {
  const gl = g.gl
  if (T.w !== w || T.h !== h) {
    gl.bindTexture(gl.TEXTURE_2D, T.t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, g.fmt, w, h, 0, gl.RED, gl.FLOAT, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.t, 0)
    T.w = w; T.h = h
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.viewport(0, 0, w, h)
}
const readPlane = (g, w, h) => {
  const gl = g.gl, red = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.FLOAT
  if (red) { const out = new Float32Array(w * h); gl.readPixels(0, 0, w, h, gl.RED, gl.FLOAT, out); return out }
  const raw = new Float32Array(w * h * 4), out = new Float32Array(w * h)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, raw)
  for (let i = 0; i < out.length; i++) out[i] = raw[i * 4]
  return out
}
const clear = gl => { gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT) }

// One brush component at w x h: per stroke the dabs build up coverage (v + a·flow·(1 − v), the
// blend ONE_MINUS_DST · src + dst), capped by density; strokes combine by max, erase strokes by
// v·(1 − s). Null without WebGL2 float targets.
export function maskBrushPlane(strokes, w, h) {
  const g = gpu()
  if (!g) return null
  const gl = g.gl
  sizeTarget(g, g.acc, w, h); clear(gl)
  for (const s of strokes) {
    const { r, hard, dabs } = maskDabs(s, w, h)
    sizeTarget(g, g.stroke, w, h); clear(gl)
    gl.useProgram(g.pDab)
    gl.uniform2f(gl.getUniformLocation(g.pDab, 'uSize'), w, h)
    gl.uniform1f(gl.getUniformLocation(g.pDab, 'uR'), r); gl.uniform1f(gl.getUniformLocation(g.pDab, 'uHard'), hard); gl.uniform1f(gl.getUniformLocation(g.pDab, 'uFlow'), s.flow / 100)
    gl.bindBuffer(gl.ARRAY_BUFFER, g.dabBuf); gl.bufferData(gl.ARRAY_BUFFER, dabs, gl.DYNAMIC_DRAW)
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dabs.length / 2)
    sizeTarget(g, g.acc, w, h)
    gl.useProgram(g.pCap)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.stroke.t); gl.uniform1i(gl.getUniformLocation(g.pCap, 'uS'), 0)
    gl.uniform1f(gl.getUniformLocation(g.pCap, 'uDensity'), s.density / 100)
    gl.enable(gl.BLEND)
    if (s.mode === 'erase') { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR) } else { gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE) }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  gl.disable(gl.BLEND)
  return readPlane(g, w, h)
}

const upload = (gl, t, unit, internal, format, w, h, data) => {
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t)
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data)
}
// A range component at w x h from the picture `src` ({ rgba, w, h, wb, gain, depth }).
// kind 0 luminance, 1 colour (labs: up to 5 OkLab targets, tol), 2 depth; band = [lo, hi, loF, hiF] in 0..1.
export function maskRangePlane(kind, src, w, h, { band = [0, 1, 0, 0], labs = [], tol = 0.045 } = {}) {
  const g = gpu()
  if (!g) return null
  const gl = g.gl
  if (kind === 2) { if (!src.depth) return null; if (g.depth.a !== src.depth.a) { upload(gl, g.depth.t, 1, gl.R8, gl.RED, src.depth.w, src.depth.h, src.depth.a); g.depth.a = src.depth.a } }
  else if (g.src.rgba !== src.rgba) { upload(gl, g.src.t, 0, gl.RGBA8, gl.RGBA, src.w, src.h, src.rgba); g.src.rgba = src.rgba }
  sizeTarget(g, g.acc, w, h); clear(gl)
  const p = g.pRange, U = n => gl.getUniformLocation(p, n)
  gl.useProgram(p)
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.src.t); gl.uniform1i(U('uSrc'), 0)
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.depth.t); gl.uniform1i(U('uDepth'), 1)
  gl.uniform2f(U('uOut'), w, h); gl.uniform1i(U('uKind'), kind); gl.uniform1f(U('uGain'), src.gain || 1)
  const wb = src.wb || [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  gl.uniformMatrix3fv(U('uWb'), false, [0, 1, 2].flatMap(c => [0, 1, 2].map(r => wb[r][c])))
  gl.uniform4f(U('uBand'), band[0], band[1], band[2], band[3])
  const L = new Float32Array(15); labs.slice(0, 5).forEach((v, i) => L.set(v, i * 3))
  gl.uniform3fv(U('uLab[0]'), L); gl.uniform1i(U('uN'), Math.min(labs.length, 5)); gl.uniform1f(U('uTol'), tol)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return readPlane(g, w, h)
}
