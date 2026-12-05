// Migrated declarations: original text and comments preserved.


let SEL_CRC = null
function selCrc(bytes) {
  if (!SEL_CRC) { SEL_CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; SEL_CRC[n] = c >>> 0 } }
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = SEL_CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export { SEL_CRC, selCrc };
