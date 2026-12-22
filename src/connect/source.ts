/**
 * Somewhere accounts of outside services are kept and used. There are two: services that are signed
 * in to directly, and a gateway a deployment may run beside the site.
 *
 * The panel owns the record of who connected what, and checks permission before it calls a source.
 * So a source may trust the `owner` and `account` it is given: neither comes from a browser. Every
 * message a source returns or throws is shown to people as it is, so it is plain Chinese and never
 * holds a credential or text from the other service.
 */
export type ServiceSource = {
  /** What can be connected here. `sign` is how: a page to approve on, one or more secrets to paste, or nothing. */
  catalog(): Promise<Offer[]>
  /** `back` is this site's address. `request` names this attempt for `progress`, and the browser never sees it.
   * `account` is one whose sign-in is being renewed, so it keeps its id. With `another` it only says which
   * service is meant, and a further account comes out. */
  start(owner: Owner, service: string, back: string, account?: Account, another?: boolean): Promise<{ url: string; request: string }>
  /** Asked while the approval page is open. */
  progress(owner: Owner, request: string): Promise<{ state: 'waiting' | 'connected' | 'failed'; account?: Account; reason?: string }>
  paste(owner: Owner, service: string, values: Record<string, string>, account?: Account, another?: boolean): Promise<Account>
  /** Everything the account can do. `reads` is true only when the source says it changes nothing.
   * `name` is at most 100 characters of letters, digits, `_`, `.` and `-`. `inputs` is a JSON Schema object. */
  actions(account: Account): Promise<Ability[]>
  /** A 2xx answer holds the data itself as JSON, without a protocol envelope. Otherwise: 400 the input is
   * not accepted, 401 the account must sign in again, 403 the account may not do this, 502 the service failed. */
  run(account: Account, action: string, input: unknown): Promise<Response>
  disconnect(account: Account): Promise<void>
}

export type Offer = {
  /** Lowercase letters, digits and `_`, at most 30. It starts the names of the account's operations.
   * When two sources offer the same one, the direct source wins. */
  service: string
  label: string
  /** A path on this site or a `data:` address. The panel already draws the well-known ones. */
  icon?: string
  group?: string
  sign: 'approve' | 'paste' | 'none'
  fields?: Field[]
}
export type Field = { name: string; label: string; secret: boolean; optional?: boolean; help?: string; link?: string }
/** `id` is the source's own number for the account. `label` says which account, such as an email address.
 * `name` and `host` describe a service which is not in the catalog. `sign` is how to sign in again. */
export type Account = { id: string; service: string; label?: string; name?: string; host?: string; sign?: Offer['sign'] }
/** `session` is the browser session asking, so that an approval can only be finished in it. */
export type Owner = { person: string; session?: string }
/** `writes` is set when the source says outright that it changes data, so nobody is asked whether it only queries.
 * `featured` marks the few most used ones. They come first, and a long list shows only them until searched.
 * `note` is the panel's own sentence about one of those. `description` stays the service's, for assistants. */
export type Ability = { name: string; title: string; description: string; inputs: unknown; reads: boolean; writes?: boolean; featured?: boolean; note?: string }

/** A refusal with a sentence for the person who asked. */
export class SourceProblem extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}
