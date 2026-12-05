// The develop engine's GPU stages (develop-engine.js keeps the CPU path as the reference and as
// the fallback): noise reduction (nr-gpu.js) and the spatial planes (planes-gpu.js), on float
// render targets. `ok` is false without EXT_color_buffer_float, and from the first pass that throws
// (a shader the driver refuses, a target that cannot be allocated) on; that render's stage then
// gets null and the engine runs the CPU path. Every pass restores the engine's program and framebuffer.
import { createGpuKit } from './gpu-kit.js'
import { createGpuNoise } from './nr-gpu.js'
import { createGpuPlanes } from './planes-gpu.js'

const OFF = { ok: false, noise: () => null, plane: () => null, readLin: () => null, dispose() {} }
// `on: false` (the engine's CPU reference) returns the switched-off stages.
export function createDevelopGpu(gl, srcTex, prog, on = true) {
  if (!on) return OFF
  const kit = createGpuKit(gl)
  if (!kit.ok) return OFF
  let noise, planes
  try { noise = createGpuNoise(kit, gl, srcTex); planes = createGpuPlanes(kit, gl, srcTex, noise.dec) } catch { kit.dispose(); return OFF }
  const back = r => { gl.useProgram(prog); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return r }
  const guard = fn => { if (!api.ok) return null; try { return back(fn()) } catch { api.ok = false; return back(null) } }
  const api = {
    ok: true,
    // White-balanced, noise-reduced linear Rec.2020 of the picture (RGBA32F), or null.
    noise: (w, h, wb, p) => guard(() => noise.run(w, h, wb, p)),
    // planes-gpu.js stage `name` ('logL', 'base', 'clarity', 'texture', 'dark'), or null.
    plane: (name, ...args) => guard(() => planes[name](...args)),
    readLin: (t, w, h) => back(noise.readLin(t, w, h)),
    dispose() { planes.dispose(); noise.dispose(); kit.dispose() }
  }
  return api
}
