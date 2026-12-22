/** The author can fix this input. The message is safe to show to them. */
export class ContentError extends Error {}

export class RequestError extends Error {
  readonly status: number
  constructor(status:number, message:string) {
    super(message)
    this.status=status
  }
}

/** The work was deleted. Whatever was being done with it stops here. */
export class Gone extends Error {}
