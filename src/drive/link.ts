import { isDriveId } from './query'

// Turns what the user pasted into a folder id. Nothing here talks to Drive: the id is verified afterwards.

export type ParsedLink =
  | { kind: 'id'; id: string; resourceKey?: string }
  | { kind: 'file' }
  | { kind: 'invalid' }

const HOST = 'drive.google.com'
const RESOURCE_KEY = /^[A-Za-z0-9_-]{1,64}$/
const FILE_SEGMENTS = new Set(['file', 'document', 'spreadsheets', 'presentation', 'forms'])

export function parseFolderInput(text: string): ParsedLink {
  const input = text.trim()
  if (!input || /\s/.test(input)) return { kind: 'invalid' }
  if (isDriveId(input)) return { kind: 'id', id: input }
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { kind: 'invalid' }
  }
  if (url.protocol !== 'https:' || url.hostname !== HOST || url.port || url.username || url.password) return { kind: 'invalid' }
  const rawKey = url.searchParams.get('resourcekey')
  const resourceKey = rawKey !== null && RESOURCE_KEY.test(rawKey) ? rawKey : undefined
  const found = (id: string | null | undefined): ParsedLink => (isDriveId(id) ? { kind: 'id', id, ...(resourceKey ? { resourceKey } : {}) } : { kind: 'invalid' })
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] === 'open' && parts.length === 1) return found(url.searchParams.get('id'))
  if (FILE_SEGMENTS.has(parts[0] ?? '')) return { kind: 'file' }
  if (parts[0] !== 'drive') return { kind: 'invalid' }
  let i = 1
  if (parts[i] === 'u' && /^\d{1,3}$/.test(parts[i + 1] ?? '')) i += 2
  if (parts[i] === 'mobile') i++
  if (parts[i] !== 'folders' || parts.length !== i + 2) return { kind: 'invalid' }
  return found(parts[i + 1])
}
