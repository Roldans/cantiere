/** The OAuth client ID, trimmed; null (local-only mode) when it is missing, blank or not text. */
export function resolveClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const id = raw.trim()
  return id ? id : null
}

export const getClientId = (): string | null => resolveClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID)

export const SCOPE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata'
export const SCOPE_METADATA = 'https://www.googleapis.com/auth/drive.metadata.readonly'
export const SCOPES = `${SCOPE_APPDATA} ${SCOPE_METADATA}`
/** Reads file contents. Asked for only when the user chooses to count PDF pages. */
export const SCOPE_FILES = 'https://www.googleapis.com/auth/drive.readonly'
export const SCOPES_WITH_FILES = `${SCOPES} ${SCOPE_FILES}`
