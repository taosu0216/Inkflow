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
export {}
