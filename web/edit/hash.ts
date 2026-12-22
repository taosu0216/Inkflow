/** A short fingerprint, so ids, classes and old words can be compared without carrying them. */
export function hash(text: string) {
  if (!text) return ''
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
  return (value >>> 0).toString(36)
}
