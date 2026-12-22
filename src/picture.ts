/** Trust the bytes, never the name. An SVG can run scripts, so it is not a picture here. */
export function pictureType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'gif'
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'
}

export type AssetType = 'png' | 'jpg' | 'webp' | 'gif' | 'mp4' | 'webm' | 'mov' | 'mp3' | 'm4a' | 'wav' | 'ogg' | 'pdf' | 'txt' | 'bin'

const holds = (bytes: Uint8Array, at: number, text: string) => Array.from(text).every((char, index) => bytes[at + index] === char.charCodeAt(0))

/** HEIC and AVIF use the same box as MP4, so only known video and audio brands count. */
function boxType(bytes: Uint8Array): AssetType {
  const brand = String.fromCharCode(...bytes.subarray(8, 12))
  if (brand === 'qt  ') return 'mov'
  if (/^M4[AB] $/.test(brand)) return 'm4a'
  return /^(?:isom|iso\d|mp4\d|avc1|M4V |dash|3gp\d|MSNV|mmp4)$/.test(brand) ? 'mp4' : 'bin'
}

/** An MP3 has a tag first, or starts straight with a layer III frame. */
function isMp3(bytes: Uint8Array) {
  if (holds(bytes, 0, 'ID3')) return bytes[3] >= 2 && bytes[3] <= 4 && bytes[4] === 0
  return bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] >> 3 & 3) !== 1 && (bytes[1] >> 1 & 3) === 1 &&
    (bytes[2] >> 4) !== 15 && (bytes[2] >> 2 & 3) !== 3
}

/** Valid UTF-8 without control characters. HTML and SVG land here too, and are only ever sent as plain text. */
function isText(bytes: Uint8Array) {
  for (let at = 0; at < bytes.length; at++) {
    const byte = bytes[at]
    if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13 || byte === 127) return false
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes as Uint8Array<ArrayBuffer>)
    return true
  } catch { return false }
}

/** What a stored file is, from its contents. txt is shown as text and bin is only downloaded. */
export function assetType(bytes: Uint8Array): AssetType {
  const picture = pictureType(bytes)
  if (picture) return picture
  if (holds(bytes, 4, 'ftyp')) return boxType(bytes)
  if (holds(bytes, 0, '\x1a\x45\xdf\xa3')) return new TextDecoder('latin1').decode(bytes.subarray(0, 64)).includes('webm') ? 'webm' : 'bin'
  if (holds(bytes, 0, 'RIFF') && holds(bytes, 8, 'WAVE')) return 'wav'
  if (holds(bytes, 0, 'OggS') && bytes[4] === 0) return 'ogg'
  if (holds(bytes, 0, '%PDF-')) return 'pdf'
  if (isMp3(bytes)) return 'mp3'
  return isText(bytes) ? 'txt' : 'bin'
}
