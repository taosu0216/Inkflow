/** What the PDF reader expects of a browser and its legacy build does not bring along. Phones often run one from before these existed. */
Promise.withResolvers ??= function <T>() {
  let resolve!: PromiseWithResolvers<T>['resolve'], reject!: PromiseWithResolvers<T>['reject']
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
AbortSignal.any ??= signals => {
  const both = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) both.abort(signal.reason)
    else signal.addEventListener('abort', () => both.abort(signal.reason), { once: true, signal: both.signal })
  }
  return both.signal
}
ArrayBuffer.prototype.transferToFixedLength ??= function (this: ArrayBuffer, length = this.byteLength) {
  const next = new Uint8Array(length)
  next.set(new Uint8Array(this, 0, Math.min(length, this.byteLength)))
  return next.buffer
}
// A response and a file each learned to give their bytes at once only lately.
for (const { prototype } of [Response, Blob]) prototype.bytes ??= async function (this: Response | Blob) { return new Uint8Array(await this.arrayBuffer()) }
export {}
