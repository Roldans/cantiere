export interface Account {
  permissionId: string
  email: string
  name: string
}

export class AccountError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountError'
  }
}

export const ABOUT_URL = 'https://www.googleapis.com/drive/v3/about?fields=' + encodeURIComponent('user(displayName,emailAddress,permissionId)')

/** Reads who the token belongs to. Needs only the Drive scopes already granted. Throws AccountError on any failure. */
export async function fetchAccount(fetchFn: typeof fetch, token: string, signal?: AbortSignal): Promise<Account> {
  let res: Response
  try {
    res = await fetchFn(ABOUT_URL, { headers: { Authorization: `Bearer ${token}` }, signal })
  } catch {
    throw new AccountError('network')
  }
  if (!res.ok) throw new AccountError(`status ${res.status}`)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new AccountError('not JSON')
  }
  const user = (body as { user?: Record<string, unknown> } | null)?.user
  const permissionId = typeof user?.permissionId === 'string' ? user.permissionId.trim() : ''
  if (!permissionId) throw new AccountError('no permissionId')
  const email = typeof user?.emailAddress === 'string' ? user.emailAddress.trim() : ''
  const name = typeof user?.displayName === 'string' ? user.displayName.trim() : ''
  return { permissionId, email, name }
}
