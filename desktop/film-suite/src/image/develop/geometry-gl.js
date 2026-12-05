// Edit > Crop on the GPU: the picture turned (quarter turns, mirror, angle) and cut to the crop,
// resampled with a Catmull-Rom bicubic filter (9 bilinear taps) in one WebGL2 pass. Output px are
// mapped back to source px by an affine (geometry.js). Without WebGL2 a 2D canvas draws it.
const VS = `#version 300 es
in vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`
const FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uSize; uniform vec3 uRx, uRy; uniform float uOutH;
out vec4 outColor;
vec4 tap(vec2 t) { return texture(uSrc, t); }
void main() {
  vec2 o = vec2(gl_FragCoord.x, uOutH - gl_FragCoord.y);
  vec2 p = vec2(dot(uRx, vec3(o, 1.0)), dot(uRy, vec3(o, 1.0)));
  if (p.x < 0.0 || p.y < 0.0 || p.x > uSize.x || p.y > uSize.y) { outColor = vec4(0.0); return; }
  vec2 s = p - 0.5, i = floor(s), f = s - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (i - 0.5) / uSize, t3 = (i + 2.5) / uSize, t12 = (i + 0.5 + w2 / w12) / uSize;
  vec4 c = tap(vec2(t0.x, t0.y)) * w0.x * w0.y + tap(vec2(t12.x, t0.y)) * w12.x * w0.y + tap(vec2(t3.x, t0.y)) * w3.x * w0.y
    + tap(vec2(t0.x, t12.y)) * w0.x * w12.y + tap(vec2(t12.x, t12.y)) * w12.x * w12.y + tap(vec2(t3.x, t12.y)) * w3.x * w12.y
    + tap(vec2(t0.x, t3.y)) * w0.x * w3.y + tap(vec2(t12.x, t3.y)) * w12.x * w3.y + tap(vec2(t3.x, t3.y)) * w3.x * w3.y;
  outColor = clamp(c, 0.0, 1.0);
}`
let G = null
function glOf() {
  if (G) return G.lost ? null : G
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
    if (!gl) { G = { lost: true }; return null }
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
    gl.useProgram(prog)
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const U = n => gl.getUniformLocation(prog, n)
    G = { canvas, gl, u: { src: U('uSrc'), size: U('uSize'), rx: U('uRx'), ry: U('uRy'), outH: U('uOutH') } }
    gl.uniform1i(G.u.src, 0)
    return G
  } catch { G = { lost: true }; return null }
}

/**
 * The picture `src` (canvas or image, sw x sh px) drawn into a new w x h 2D canvas through
 * `inv` (output px -> source px, [a, b, c, d, e, f] as in geometry.js). `gpu` false: 2D canvas only.
 */
export function geomResample(src, sw, sh, inv, w, h, gpu = true) {
  const out = document.createElement('canvas'); out.width = w; out.height = h
  const g2 = out.getContext('2d')
  const R = gpu ? glOf() : null
  if (R) {
    try {
      const { gl, canvas, u } = R
      canvas.width = w; canvas.height = h
      gl.viewport(0, 0, w, h)
      gl.activeTexture(gl.TEXTURE0)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src)
      gl.uniform2f(u.size, sw, sh); gl.uniform1f(u.outH, h)
      gl.uniform3f(u.rx, inv[0], inv[2], inv[4]); gl.uniform3f(u.ry, inv[1], inv[3], inv[5])
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      if (gl.getError() === gl.NO_ERROR) { g2.drawImage(canvas, 0, 0); out.dataset.gpu = 'true'; return out }
    } catch { /* the 2D path below */ }
  }
  // Forward of `inv`: output = M source.
  const det = inv[0] * inv[3] - inv[1] * inv[2], a = inv[3] / det, b = -inv[1] / det, c = -inv[2] / det, d = inv[0] / det
  g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high'
  g2.setTransform(a, b, c, d, -(a * inv[4] + c * inv[5]), -(b * inv[4] + d * inv[5]))
  g2.drawImage(src, 0, 0)
  out.dataset.gpu = 'false'
  return out
}
