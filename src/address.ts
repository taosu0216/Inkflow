/** URL.parse without its newness: phones often run a browser from before it existed, and one missing function stops the whole page. */
export function parseUrl(text: string) {
  try { return new URL(text) } catch { return null }
}
