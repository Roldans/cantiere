// Typed failures of the Drive layer. None of them ever carries the access token, a URL or a response body.

export class AuthExpiredError extends Error {
  constructor() {
    super('Drive session expired')
    this.name = 'AuthExpiredError'
  }
}

/** 'rate' is a per-second limit (retried); 'quota' is a daily or storage limit (not retried). */
export type HttpKind = 'rate' | 'quota' | 'notFound' | 'scope' | 'forbidden' | 'server' | 'other'

export class DriveHttpError extends Error {
  readonly status: number
  readonly reason: string
  readonly kind: HttpKind
  constructor(status: number, reason: string, kind: HttpKind) {
    super(`Drive request failed (${status}${reason ? ` ${reason}` : ''})`)
    this.name = 'DriveHttpError'
    this.status = status
    this.reason = reason
    this.kind = kind
  }
}

export class DriveNetworkError extends Error {
  readonly timedOut: boolean
  constructor(timedOut = false) {
    super(timedOut ? 'Drive request timed out' : 'Drive request failed to connect')
    this.name = 'DriveNetworkError'
    this.timedOut = timedOut
  }
}

export class DriveAbortError extends Error {
  constructor() {
    super('Drive request cancelled')
    this.name = 'AbortError'
  }
}

export class MalformedResponseError extends Error {
  constructor(what: string) {
    super(`Unexpected Drive response: ${what}`)
    this.name = 'MalformedResponseError'
  }
}

/** Drive said the answer may be missing something (incompleteSearch). */
export class IncompleteResultError extends Error {
  constructor() {
    super('Drive reported an incomplete result')
    this.name = 'IncompleteResultError'
  }
}

export class ScanLimitError extends Error {
  readonly limit: number
  constructor(limit: number) {
    super(`Folder is too large to scan (limit ${limit})`)
    this.name = 'ScanLimitError'
    this.limit = limit
  }
}

export class FolderNotFoundError extends Error {
  constructor() {
    super('Folder not reachable')
    this.name = 'FolderNotFoundError'
  }
}

export type LinkProblem = 'notFolder' | 'trashed'

export class FolderRejectedError extends Error {
  readonly problem: LinkProblem
  constructor(problem: LinkProblem) {
    super(`Folder rejected: ${problem}`)
    this.name = 'FolderRejectedError'
    this.problem = problem
  }
}

export type FailureKind = 'cancelled' | 'auth' | 'rate' | 'network' | 'notFound' | 'tooBig' | 'scope' | 'incomplete' | 'other'

/** One label per failure, so the UI picks a message without looking at error classes. */
export function failureKind(e: unknown): FailureKind {
  if (e instanceof DriveAbortError || (e instanceof Error && e.name === 'AbortError')) return 'cancelled'
  if (e instanceof AuthExpiredError) return 'auth'
  if (e instanceof ScanLimitError) return 'tooBig'
  if (e instanceof FolderNotFoundError || e instanceof FolderRejectedError) return 'notFound'
  if (e instanceof IncompleteResultError) return 'incomplete'
  if (e instanceof DriveNetworkError) return 'network'
  if (e instanceof DriveHttpError) {
    if (e.kind === 'rate' || e.kind === 'quota') return 'rate'
    if (e.kind === 'notFound' || e.kind === 'forbidden') return 'notFound'
    if (e.kind === 'scope') return 'scope'
    if (e.kind === 'server') return 'network'
  }
  return 'other'
}
