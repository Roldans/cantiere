import type { AuthStatus } from '../auth/session'

export type DriveBlock = 'local' | 'signedOut' | 'expired' | 'scope' | 'files'

/** Why Drive cannot be used right now, or null when it can. Counting pages also needs permission to read files. */
export function driveBlock(auth: { status: AuthStatus; canReadFolders: boolean; canReadFiles: boolean }, pages: boolean): DriveBlock | null {
  if (auth.status === 'local') return 'local'
  if (auth.status === 'signedOut') return 'signedOut'
  if (auth.status === 'expired') return 'expired'
  if (!auth.canReadFolders) return 'scope'
  return pages && !auth.canReadFiles ? 'files' : null
}
