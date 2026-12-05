// Targeted adjustment (Tone Curve and Color Mixer): one fragment of the develop pass, drawn into a
// 1 x 1 target, reports what enters a stage at one picture pixel. Mode 1: the encoded r, g, b that
// enter the tone curve (after the gamut map and the encode; the curve never changes them, so a point
// placed there stays under the pointer while it is dragged). Mode 2: the colour that enters the
// Color Mixer, as the mixer sees it: the band it falls into, the blend towards the next band (the
// raised-cosine weight of mixer.js) and its OkLab chroma. Needs MIXER_GLSL and COLOR_GLSL before it.
import { MIXER_BANDS } from '../groups/mixer.js'

// Below this OkLab chroma a pixel reads as neutral (about half a just-noticeable colour difference):
// the matrices leave greys a chroma near 1e-5 with an arbitrary hue, which must not pick a band.
export const TAT_NEUTRAL_CHROMA = 0.01

export const TAT_PROBE_GLSL = `
uniform int uProbe; uniform ivec2 uProbeAt;
vec4 mixerProbe(vec3 d) {
  vec3 lms = OK_TO_LMS * d;
  vec3 lab = OK_TO_LAB * (sign(lms) * pow(abs(lms), vec3(1.0 / 3.0)));
  float c = length(lab.yz);
  if (c < 1e-7) return vec4(0.0);
  float h = atan(lab.z, lab.y);
  for (int i = 0; i < 8; i++) {
    int j = (i + 1) % 8;
    float span = mod(okWrap(MIX_HUE[j] - MIX_HUE[i]), 6.28318531), dd = mod(okWrap(h - MIX_HUE[i]), 6.28318531);
    if (dd <= span) return vec4((float(i) + 0.5) / 8.0, 0.5 - 0.5 * cos(dd / span * 3.14159265), min(c, 1.0), 1.0);
  }
  return vec4(0.0);
}`

export function createTatProbe(gl, U) {
  // Float readback when the context offers it (exact values); else 8 bits (1/255 steps).
  const float = Boolean(gl.getExtension('EXT_color_buffer_float'))
  const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer()
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb)
  gl.renderbufferStorage(gl.RENDERBUFFER, float ? gl.RGBA32F : gl.RGBA8, 1, 1)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.uniform1i(U('uProbe'), 0)
  return {
    // `at`: { x, y, mode } in picture px (row 0 at the top); `draw` issues the pass with every
    // uniform of the document already set.
    read(at, draw, w, h) {
      const x = Math.min(w - 1, Math.max(0, Math.floor(at.x))), y = Math.min(h - 1, Math.max(0, Math.floor(at.y)))
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.viewport(0, 0, 1, 1)
      gl.uniform1i(U('uProbe'), at.mode === 2 ? 2 : 1)
      gl.uniform2i(U('uProbeAt'), x, y)
      draw()
      const raw = float ? new Float32Array(4) : new Uint8Array(4)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, raw)
      gl.uniform1i(U('uProbe'), 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, w, h)
      const v = float ? [...raw] : [...raw].map(b => b / 255)
      if (at.mode !== 2) return { x, y, rgb: v.slice(0, 3) }
      if (v[3] < 0.5 || v[2] < TAT_NEUTRAL_CHROMA) return { x, y, neutral: true }
      const i = Math.min(7, Math.max(0, Math.floor(v[0] * 8))), j = (i + 1) % 8
      // Weights of the two bands exactly as the mixer blends them: (1 - s) for band i, s for band j.
      return { x, y, neutral: false, chroma: v[2], bands: [[MIXER_BANDS[i][0], 1 - v[1]], [MIXER_BANDS[j][0], v[1]]] }
    }
  }
}
