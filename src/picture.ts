/** Trust the bytes, never the name. An SVG can run scripts, so it is not a picture here. */
export function pictureType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'gif'
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'
}

/** Temporary stand-in until the files branch adds the real one. */
export function assetType(bytes: Uint8Array): string {
  const picture = pictureType(bytes)
  if (picture) return picture
  const head = String.fromCharCode(...bytes.subarray(0, 5))
  if (head === '%PDF-') return 'pdf'
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).includes('\0') ? 'bin' : 'txt' } catch { return 'bin' }
}
