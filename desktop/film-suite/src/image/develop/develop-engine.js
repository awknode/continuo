// The develop engine: one WebGL2 pass over the picture, float math in linear Rec.2020.
// Groups add a scene-linear stage and/or a display stage; the document (develop-doc.js) holds
// only our values. Works on a DOM canvas or an OffscreenCanvas (worker).
import { GREY, LUMA_2020, LUMA_SRGB, REC2020_TO_SRGB, SRGB_TO_2020, glslMat3 as mat3, linearRec2020, logLuminance, logLuminanceLinear } from './develop-math.js'
import { developValues } from './develop-doc.js'
import { COLOR_GLSL, colorUniforms, colorWbMatrix } from './groups/color.js'
import { CURVE_GLSL, CURVE_N, curveKey as curveKeyOf, curveTable, curveUniforms } from './groups/curve.js'
import { GRADING_GLSL, gradingUniforms, gradingWheels } from './groups/grading.js'
import { MIXER_GLSL, mixerBands, mixerUniforms } from './groups/mixer.js'
import { DETAIL_GLSL, applyNoiseReduction, detailNeedsTexture, detailUniforms, noiseKey, noiseParams } from './groups/detail.js'
import { EFFECTS_GLSL, airlight, clarityPlane, darkPlane, effectsNeeds, effectsUniforms, texturePlane } from './groups/effects.js'
import { LIGHT_GLSL, TONE_N, lightBase, lightNeedsBase, lightUniforms, toneTable } from './groups/light.js'
import { MASKS_GLSL, MASK_MAX, maskPlane, maskShapeKey, maskTerms, masksDraw, masksNeed } from './masks.js'
import { TAT_PROBE_GLSL, createTatProbe } from './tat/tat-probe.js'
import { maskSourceOf } from './mask-kinds.js'
import { createDevelopGpu } from './gpu/develop-gpu.js'

const VS = `#version 300 es
in vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`
const FS = `#version 300 es
precision highp float; precision highp int;
const vec3 LUMA_2020 = vec3(${LUMA_2020.join(', ')}), LUMA_OUT = vec3(${LUMA_SRGB.join(', ')});
const mat3 SRGB_TO_WORK = ${mat3(SRGB_TO_2020)}, WORK_TO_SRGB = ${mat3(REC2020_TO_SRGB)};
uniform highp sampler2D uSrc, uLin; uniform int uFlipY, uLinOn, uClip, uBaseOn;
out vec4 outColor;
${LIGHT_GLSL}
${COLOR_GLSL}
${MIXER_GLSL}
${GRADING_GLSL}
${DETAIL_GLSL}
${EFFECTS_GLSL}
${CURVE_GLSL}
${MASKS_GLSL}
${TAT_PROBE_GLSL}
vec3 dec(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v)); }
vec3 enc(vec3 v) { v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v)); }
vec3 gamutMap(vec3 r) {
  float y = clamp(dot(r, LUMA_OUT), 0.0, 1.0), t = 1.0;
  for (int k = 0; k < 3; k++) { float c = r[k]; if (c < 0.0) t = min(t, y / max(y - c, 1e-9)); else if (c > 1.0) t = min(t, (1.0 - y) / max(c - y, 1e-9)); }
  return t < 1.0 ? vec3(y) + (r - vec3(y)) * t : r;
}
float logLum(vec3 c) { return log2(max(dot(c, LUMA_2020), 1e-7) / ${GREY.toFixed(2)}); }
void main() {
  ivec2 size = textureSize(uSrc, 0), p = uProbe != 0 ? uProbeAt : ivec2(gl_FragCoord.xy);
  if (uFlipY == 1 && uProbe == 0) p.y = size.y - 1 - p.y;
  // With noise reduction the CPU hands over the white-balanced, filtered linear picture (uLin).
  vec3 c = uLinOn == 1 ? texelFetch(uLin, p, 0).rgb : colorScene(SRGB_TO_WORK * dec(texelFetch(uSrc, p, 0).rgb));
  // Pipeline order: white balance (scene linear, before exposure), noise reduction, exposure, dehaze, then one EV
  // delta from local tone, clarity, texture and sharpening; the tone map; the colour mixer, vibrance / saturation, grading and the
  // vignette on display-linear values; the gamut map, the encode, the tone curve (encoded values)
  // and grain last.
  // Masks (LightCraft finish.rs): their weighted local values summed here once (mk0..mk3, masks.js)
  // and added to the global ones; local exposure, temp and tint after dehaze, before local tone.
  masksSum(p);
  float dz = uDehaze + mk2.z;
  bool local = lightLocalOn() || uClar != 0.0 || uTex != 0.0 || uSharp != 0.0 || dz != 0.0 || uMkN > 0;
  float lPre = local ? logLum(c) : 0.0, l0 = lPre + uEv;
  c *= uGain;
  c = effectsDehaze(c, p, dz);
  if (local) {
    if (mk0.x != 0.0) c *= exp2(mk0.x);
    if (mk0.y != 0.0 || mk0.z != 0.0) {
      float y0 = dot(c, LUMA_2020);
      c = vec3(c.r * (1.0 + 0.3 * mk0.y), c.g * (1.0 - 0.22 * mk0.z), max(c.b * (1.0 - 0.3 * mk0.y), 0.0));
      c *= y0 / max(dot(c, LUMA_2020), 1e-9);
    }
    float l1 = dz != 0.0 || mk0.x != 0.0 ? logLum(c) : l0;
    float base = (uBaseOn == 1 ? lightBaseAt(p) : lPre) + uEv + (l1 - l0);
    float delta = lightLocal(base, uHl + mk1.x, uSh + mk1.y) + effectsDetail(lPre, base, p, uClar + mk2.y, uTex + mk2.x) + detailSharpen(lPre - texelFetch(uTexture, p, 0).r);
    if (mk1.z != 0.0) delta += mk1.z * 0.8 * lcSmooth(0.5, 3.0, l1);
    if (mk1.w != 0.0) delta += mk1.w * 0.8 * (1.0 - lcSmooth(-6.0, -1.5, l1));
    if (mk0.w != 0.0) delta += mk0.w * 0.14 * clamp(l1, -6.0, 4.0);
    if (delta != 0.0) c *= exp2(delta);
  }
  c = lightTone(c);
  // Targeted adjustment (tat-probe.js): one fragment reports what enters the mixer or the curve.
  if (uProbe == 2) { outColor = mixerProbe(c); return; }
  c = gradingDisplay(colorDisplay(mixerDisplay(c), mk2.w, mk3.x));
  c = effectsVignette(c, p, size);
  vec3 e = enc(gamutMap(WORK_TO_SRGB * c));
  if (uProbe == 1) { outColor = vec4(e, 1.0); return; }
  vec3 o = clamp(effectsGrain(curveApply(e), p, size), 0.0, 1.0);
  // Clipping view (Lightroom): 1 shadows blue, 2 highlights red (a channel at 0 / 255 after the 8-bit
  // encode); 4 the highlight threshold view (black, clipped channels lit), 8 the shadow one (white).
  if (uClip == 4) o = step(vec3(254.5 / 255.0), o);
  else if (uClip == 8) o = step(vec3(0.5 / 255.0), o);
  else if ((uClip & 2) != 0 && max(o.r, max(o.g, o.b)) >= 254.5 / 255.0) o = vec3(1.0, 0.0, 0.0);
  else if ((uClip & 1) != 0 && min(o.r, min(o.g, o.b)) < 0.5 / 255.0) o = vec3(0.1, 0.45, 1.0);
  outColor = vec4(o, texelFetch(uSrc, p, 0).a); // a layer mask (Remove background) keeps its transparency
}`

export const DEVELOP_PROCESS = 1

// `gpu: false` keeps every stage on the CPU (the reference; also the path without float render targets).
export function createDevelopEngine(canvas, { gpu: useGpu = true } = {}) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error('WebGL2 is not available')
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
  const prog = gl.createProgram()
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
  gl.useProgram(prog)
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const aPos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
  const U = name => gl.getUniformLocation(prog, name)
  const tex = (unit, name) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.uniform1i(U(name), unit); return t }
  const tSrc = tex(0, 'uSrc'), tBase = tex(1, 'uBase'), tTone = tex(2, 'uTone')
  const tClar = tex(3, 'uClarity'), tTexr = tex(4, 'uTexture'), tDark = tex(5, 'uDark'), tCurve = tex(6, 'uCurve'), tLin = tex(7, 'uLin')
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  const upR32 = (t, unit, data, w, h) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, data) }
  for (const [t, unit] of [[tBase, 1], [tClar, 3], [tTexr, 4], [tDark, 5], [tCurve, 6]]) upR32(t, unit, new Float32Array(1), 1, 1)
  const upRgb32 = (data, w, h) => { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tLin); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, w, h, 0, gl.RGB, gl.FLOAT, data) }
  upRgb32(new Float32Array(3), 1, 1)
  // The masks' weight planes: one R16F layer per drawn mask (unit 8), rebuilt per layer when its shape changes.
  const tMasks = gl.createTexture()
  const masksAlloc = (w, h, n) => {
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tMasks)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v)
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R16F, w, h, n, 0, gl.RED, gl.FLOAT, null)
  }
  masksAlloc(1, 1, 1)
  gl.uniform1i(U('uMasks'), 8)
  let pic = null, toneKey = '', curveKey = ''
  const probe = createTatProbe(gl, U)
  const gpu = createDevelopGpu(gl, tSrc, prog, useGpu)
  const api = {
    // `rgba`: 8-bit sRGB pixels of the Original, row 0 at the top. `seed`: the grain pattern
    // (uint32, stable per picture so grain does not crawl between renders).
    setPicture(rgba, w, h, seed = 0) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tSrc)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      pic = { w, h, rgba, seed: seed >>> 0, sourceKey: null, lin: null, linTex: null, linKey: null, nrPath: '', planePath: '', logL: null, gL: null, base: null, clarity: null, texture: null, dark: null, air: 1, mkKeys: [], mkN: -1 }
      canvas.width = w; canvas.height = h
    },
    // Draw `doc` (develop-doc values). Returns false without a picture. `draft` (while a control is
    // dragged): on the GPU (gpu/) a draft is exact, noise reduction and every plane included. On the
    // CPU path (no float render targets), when white balance or noise reduction moved, it keeps the
    // planes of the last source instead of rebuilding them: the white balance itself is exact
    // (shader), the local-tone, clarity, texture and dehaze planes lag and noise reduction is
    // skipped. The caller renders once more without `draft` when the gesture settles, which is exact.
    render(doc, { draft = false, clip = 0, probe: at = null } = {}) {
      if (!pic) return false
      const light = developValues(doc, 'light'), color = developValues(doc, 'color'), fx = developValues(doc, 'effects'), curve = developValues(doc, 'curve'), grade = developValues(doc, 'grading'), mix = developValues(doc, 'mixer'), det = developValues(doc, 'detail')
      const wb = colorWbMatrix(color), { w, h } = pic
      // The source of every later stage is the white-balanced picture, noise-reduced on the CPU when
      // noise reduction is on (LightCraft: denoise before the planes). Planes are built from that
      // source once per source key and only when a control needs them; dragging reuses them.
      const nr = noiseParams(det)
      const sourceKey = (wb ? wb.flat().join(',') : 'as-is') + '|' + noiseKey(nr)
      // On the GPU the planes follow every render, drafts included (planes-gpu.js); the CPU path
      // keeps the last source's planes while a control is dragged.
      const fresh = pic.sourceKey !== sourceKey && !(draft && pic.sourceKey !== null && !gpu.ok)
      if (fresh) Object.assign(pic, { sourceKey, logL: null, gL: null, base: null, clarity: null, texture: null, dark: null })
      // The noise-reduced source (uLin): on the GPU whenever it moved, drafts included; on the CPU
      // only for an exact render. `pic.lin` is its CPU copy, read back only when a CPU plane needs it.
      if (!nr) Object.assign(pic, { lin: null, linTex: null, linKey: null, nrPath: '' })
      else if (pic.linKey !== sourceKey) {
        const t = gpu.ok ? gpu.noise(w, h, wb, nr) : null
        if (t) Object.assign(pic, { lin: null, linTex: t, linKey: sourceKey, nrPath: 'gpu' })
        else if (fresh) { pic.lin = applyNoiseReduction(linearRec2020(pic.rgba, w, h, wb), w, h, nr); upRgb32(pic.lin, w, h); Object.assign(pic, { linTex: null, linKey: sourceKey, nrPath: 'cpu' }) }
      }
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, pic.linTex || tLin)
      // A CPU draft over a stale source draws from the original pixels with the new white balance.
      const linOn = Boolean(nr) && pic.linKey === sourceKey
      gl.uniform1i(U('uLinOn'), linOn ? 1 : 0)
      const linCpu = () => (linOn && !pic.lin && pic.linTex ? (pic.lin = gpu.readLin(pic.linTex, w, h)) : linOn ? pic.lin : null)
      const logL = () => pic.logL || (pic.logL = linCpu() ? logLuminanceLinear(linCpu(), w, h) : logLuminance(pic.rgba, w, h, wb))
      const masks = masksDraw(doc.masks), mneed = masksNeed(masks)
      const need = effectsNeeds(fx)
      need.clarity = need.clarity || mneed.clarity; need.texture = need.texture || mneed.texture; need.dark = need.dark || mneed.dark
      const baseOn = lightNeedsBase(light) || mneed.base
      gl.uniform1i(U('uBaseOn'), baseOn ? 1 : 0)
      // Each plane on the GPU when it can (its texture), else on the CPU (uploaded into the engine's own).
      const linTex = linOn ? pic.linTex || tLin : null
      const gL = () => pic.gL || (pic.gL = gpu.plane('logL', w, h, wb, linTex))
      const plane = (key, t, unit, onGpu, onCpu) => {
        if (pic[key]) return
        const g = gpu.ok ? onGpu() : null
        if (g) { pic[key] = g; pic.planePath = 'gpu'; return }
        pic[key] = t; pic.planePath = 'cpu'; upR32(t, unit, onCpu(), w, h)
      }
      if (baseOn) plane('base', tBase, 1, () => gL() && gpu.plane('base', gL(), w, h), () => lightBase(logL(), w, h))
      if (need.clarity) plane('clarity', tClar, 3, () => gL() && gpu.plane('clarity', gL(), w, h), () => clarityPlane(logL(), w, h))
      if (need.texture || detailNeedsTexture(det)) plane('texture', tTexr, 4, () => gL() && gpu.plane('texture', gL(), w, h), () => texturePlane(logL(), w, h))
      if (need.dark) plane('dark', tDark, 5, () => { const d = gpu.plane('dark', w, h, wb, linTex); if (d) pic.air = d.air; return d && d.tex }, () => { const d = darkPlane(linCpu() || linearRec2020(pic.rgba, w, h, wb), w, h); pic.air = airlight(d); return d })
      for (const [key, t, unit] of [['base', tBase, 1], ['clarity', tClar, 3], ['texture', tTexr, 4], ['dark', tDark, 5]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, pic[key] || t) }
      for (const [k, v] of Object.entries(effectsUniforms(fx, pic.air, light.exposure, Math.max(w, h)))) gl.uniform1f(U(k), v)
      gl.uniform1ui(U('uGrainSeed'), pic.seed)
      gl.uniform1i(U('uWbOn'), wb ? 1 : 0)
      if (wb) gl.uniformMatrix3fv(U('uWb'), false, [0, 1, 2].flatMap(c => [0, 1, 2].map(r => wb[r][c])))
      for (const [k, v] of Object.entries(colorUniforms(color))) gl.uniform1f(U(k), v)
      for (const [k, v] of Object.entries(gradingUniforms(grade))) gl.uniform1f(U(k), v)
      for (const [k, v] of Object.entries(detailUniforms(det))) gl.uniform1f(U(k), v)
      gl.uniform3fv(U('uWheel'), gradingWheels(grade))
      for (const [k, v] of Object.entries(mixerUniforms(mix))) gl.uniform1f(U(k), v)
      gl.uniform3fv(U('uMix'), mixerBands(mix))
      const key = `${light.contrast}|${light.whites}|${light.blacks}`
      if (key !== toneKey) { upR32(tTone, 2, toneTable(light), TONE_N, 1); toneKey = key }
      for (const [k, v] of Object.entries(lightUniforms(light))) gl.uniform1f(U(k), v)
      const ck = curveKeyOf(curve)
      if (ck !== curveKey) { const t = curveTable(curve); if (t) upR32(tCurve, 6, t, CURVE_N, 3); gl.uniform1i(U('uCurveOn'), t ? 1 : 0); curveKey = ck }
      for (const [k, v] of Object.entries(curveUniforms(curve))) gl.uniform1f(U(k), v)
      // Mask planes: a layer is rebuilt only when its shape changed (Amount and the local values are uniforms).
      if (masks.length !== pic.mkN) { masksAlloc(w, h, Math.max(1, masks.length)); pic.mkN = masks.length; pic.mkKeys = [] }
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tMasks)
      // Brush strokes are painted at picture size; range masks read the picture as this render does.
      const msrc = masks.length ? maskSourceOf(pic.rgba, w, h, wb, light.exposure) : null
      masks.forEach((m, i) => { const k = maskShapeKey(m, msrc); if (pic.mkKeys[i] !== k) { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.FLOAT, maskPlane(m, w, h, logL, msrc)); pic.mkKeys[i] = k } })
      const terms = new Float32Array(MASK_MAX * 16)
      masks.forEach((m, i) => terms.set(maskTerms(m), i * 16))
      gl.uniform4fv(U('uMkT'), terms)
      gl.uniform1i(U('uMkN'), masks.length)
      gl.uniform1i(U('uFlipY'), 1)
      gl.uniform1i(U('uClip'), clip | 0)
      if (at) return probe.read(at, () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4), pic.w, pic.h)
      gl.viewport(0, 0, pic.w, pic.h)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      return true
    },
    // What enters the curve (mode 1: encoded r, g, b) or the mixer (mode 2: band, blend, chroma) at picture
    // px x, y (row 0 at the top), for `doc` as `render` would draw it; the canvas is not touched.
    probe(doc, x, y, mode, draft = false) { return pic ? api.render(doc, { draft, probe: { x, y, mode } }) : null },
    // RGBA8 of the last render, row 0 at the top (tests, export).
    read() {
      const { w, h } = pic, raw = new Uint8Array(w * h * 4), out = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw)
      for (let y = 0; y < h; y++) out.set(raw.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
      return out
    },
    // Where the last noise reduction and the last built plane ran: 'gpu', 'cpu' or '' (none);
    // `gpu`: float targets usable.
    info() { return { gpu: gpu.ok, nr: pic ? pic.nrPath : '', planes: pic ? pic.planePath : '' } },
    dispose() { gpu.dispose(); const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext() }
  }
  return api
}
