import type { AuthStatus } from '../auth/session'

export type DriveBlock = 'local' | 'signedOut' | 'expired' | 'scope'

/** Why Drive cannot be used right now, or null when it can. */
export function driveBlock(auth: { status: AuthStatus; canReadFolders: boolean }): DriveBlock | null {
  if (auth.status === 'local') return 'local'
  if (auth.status === 'signedOut') return 'signedOut'
  if (auth.status === 'expired') return 'expired'
  return auth.canReadFolders ? null : 'scope'
}
