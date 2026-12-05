// Noise reduction on the GPU: the same procedure, constants and order as applyNoiseReduction
// (groups/detail.js, the CPU reference), on float render targets. The source is decoded with the
// CPU's own 8-bit table and white-balanced as linearRec2020 does; luminance runs the self-guided
// filter on log2 luminance (box means as separable passes, gpu-kit.js), colour blurs the
// chromaticity rgb / Y and re-applies the luminance. The result (linear Rec.2020, RGBA32F, row 0
// at the top like the CPU planes) is what the engine's pass reads as uLin.
import { LUMA_2020, GREY, SRGB_TO_2020, glslMat3, srgbToLinear } from '../develop-math.js'
import { GPU_HEAD } from './gpu-kit.js'

const LUM = `float lumOf(vec3 c) { return (c.r * ${LUMA_2020[0]} + c.g * ${LUMA_2020[1]}) + c.b * ${LUMA_2020[2]}; }
float logLumOf(vec3 c) { return log2(max(lumOf(c), 1e-7) / ${GREY.toFixed(2)}); }`
// 8-bit sRGB -> white-balanced linear Rec.2020 (linearRec2020: matrix, then the white balance, clipped at 0).
// Shared with planes-gpu.js: linAt(p) with the samplers uSrc, uDec and the uniforms of wbUniforms().
export const LIN_GLSL = `uniform sampler2D uSrc, uDec; uniform mat3 uWb; uniform int uWbOn;
const mat3 TO_WORK = ${glslMat3(SRGB_TO_2020)};
float dec(float v) { return texelFetch(uDec, ivec2(int(v * 255.0 + 0.5), 0), 0).r; }
vec3 linAt(ivec2 p) {
  vec3 s = texelFetch(uSrc, p, 0).rgb, c = TO_WORK * vec3(dec(s.r), dec(s.g), dec(s.b));
  return uWbOn == 1 ? max(uWb * c, vec3(0.0)) : c;
}`
export const LUM_GLSL = LUM
// `wb`: row-major white-balance matrix or null -> the uniforms of LIN_GLSL (column-major uWb).
export const wbUniforms = wb => ({ uWb: ['Matrix3fv', false, wb ? [0, 1, 2].flatMap(c => [0, 1, 2].map(r => wb[r][c])) : [1, 0, 0, 0, 1, 0, 0, 0, 1]], uWbOn: ['1i', wb ? 1 : 0] })
const LIN_FS = GPU_HEAD + LIN_GLSL + `
void main() { o = vec4(linAt(ivec2(gl_FragCoord.xy)), 1.0); }`
// Luminance: the guide l and l² (their Gaussian means give the local mean and variance).
const L_FS = GPU_HEAD + LUM + `uniform sampler2D uLin;
void main() { float l = logLumOf(texelFetch(uLin, ivec2(gl_FragCoord.xy), 0).rgb); o = vec4(l, l * l, 0.0, 0.0); }`
const AB_FS = GPU_HEAD + `uniform sampler2D uIn; uniform float uEps;
void main() { vec2 m = texelFetch(uIn, ivec2(gl_FragCoord.xy), 0).rg; float v = max(m.y - m.x * m.x, 0.0), a = v / (v + uEps); o = vec4(a, m.x - a * m.x, 0.0, 0.0); }`
const L_APPLY_FS = GPU_HEAD + LUM + `uniform sampler2D uLin, uAB; uniform float uK;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = texelFetch(uLin, p, 0).rgb; vec2 ab = texelFetch(uAB, p, 0).rg;
  float l = logLumOf(c), g = ab.x * l + ab.y;
  o = vec4(c * exp2((g - l) * uK), 1.0);
}`
// Colour: chromaticity rgb / max(Y, 1e-6), blurred, moved toward by t, times the unclamped Y.
const C_FS = GPU_HEAD + LUM + `uniform sampler2D uLin;
void main() { vec3 c = texelFetch(uLin, ivec2(gl_FragCoord.xy), 0).rgb; o = vec4(c / max(lumOf(c), 1e-6), 0.0); }`
const C_APPLY_FS = GPU_HEAD + LUM + `uniform sampler2D uLin, uBlur; uniform float uT;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = texelFetch(uLin, p, 0).rgb, b = texelFetch(uBlur, p, 0).rgb;
  float y = lumOf(c); vec3 ch = c / max(y, 1e-6);
  o = vec4(max((ch + (b - ch) * uT) * y, vec3(0.0)), 1.0);
}`

// `kit` (createGpuKit), the engine's source texture (RGBA8, row 0 at the top). Three RGBA32F
// targets per picture size, allocated on first use. run(w, h, wb, p) returns the texture with the
// result, or null when the targets cannot be allocated (the engine then uses the CPU path).
export function createGpuNoise(kit, gl, srcTex) {
  let size = '', T = null
  const decLut = (() => {
    const t = gl.createTexture(), d = new Float32Array(256)
    for (let i = 0; i < 256; i++) d[i] = Math.fround(srgbToLinear(i / 255))
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 256, 1, 0, gl.RED, gl.FLOAT, d)
    return t
  })()
  const free = () => { if (T) T.forEach(kit.free); T = null; size = '' }
  const alloc = (w, h) => {
    if (size === `${w}x${h}` && T) return true
    free()
    const t = [kit.target(w, h), kit.target(w, h), kit.target(w, h)]
    if (t.some(x => !x)) { t.forEach(kit.free); return false }
    T = t; size = `${w}x${h}`
    return true
  }
  // `wb`: row-major white-balance matrix or null; `p`: noiseParams() (non-null).
  const run = (w, h, wb, p) => {
    if (!alloc(w, h)) return null
    const [A, B, C] = T, other = (...used) => T.find(t => !used.includes(t))
    let lin = kit.run(LIN_FS, { uSrc: srcTex, uDec: decLut }, wbUniforms(wb), A, w, h)
    if (p.l) {
      const m = kit.gaussian(kit.run(L_FS, { uLin: lin }, {}, B, w, h), [C, B], w, h, p.l.sigma)
      const ab = kit.gaussian(kit.run(AB_FS, { uIn: m }, { uEps: ['1f', p.l.eps] }, other(lin, m), w, h), [m, other(lin, m)], w, h, p.l.sigma)
      lin = kit.run(L_APPLY_FS, { uLin: lin, uAB: ab }, { uK: ['1f', p.l.k] }, other(lin, ab), w, h)
    }
    if (p.c) {
      const ch = other(lin), spare = other(lin, ch)
      const b = kit.gaussian(kit.run(C_FS, { uLin: lin }, {}, ch, w, h), [spare, ch], w, h, p.c.sigma)
      lin = kit.run(C_APPLY_FS, { uLin: lin, uBlur: b }, { uT: ['1f', p.c.t] }, other(lin, b), w, h)
    }
    kit.done()
    return lin
  }
  // The result as the CPU path holds it (3 floats per pixel), for the planes still built on the CPU.
  const readLin = (t, w, h) => {
    const rgba = kit.read(t, w, h), lin = new Float32Array(w * h * 3)
    for (let i = 0, j = 0; i < lin.length; i += 3, j += 4) { lin[i] = rgba[j]; lin[i + 1] = rgba[j + 1]; lin[i + 2] = rgba[j + 2] }
    return lin
  }
  const dispose = () => { free(); gl.deleteTexture(decLut) }
  return { run, readLin, free, dispose, dec: decLut }
}
