// Building Drive `q` expressions. Free text is escaped; folder ids must pass isDriveId before they are put into
// a query, and are never treated as free text.

export const FOLDER_MIME = 'application/vnd.google-apps.folder'
export const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut'
export const GOOGLE_NATIVE_PREFIX = 'application/vnd.google-apps.'
/** Most parent folders in one files.list query. The documented q length limit is none, so this stays conservative. */
export const MAX_PARENTS_PER_QUERY = 20

export const MY_DRIVE_ROOT = 'root'

/** Ids Google issues are letters, digits, dash and underscore, at least 10 long. Anything else is never sent. */
export function isDriveId(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z0-9_-]{10,}$/.test(s)
}

/** Escapes text for a single-quoted q literal: backslash first, then the quote. Control characters become spaces. */
export function escapeQ(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

export function folderSearchQuery(text: string): string {
  return `mimeType='${FOLDER_MIME}' and trashed=false and name contains '${escapeQ(text.trim())}'`
}

/** Folders and shortcuts directly inside one folder, for browsing. Shortcuts are filtered by target type after the call. */
export function browseQuery(parentId: string): string {
  if (parentId !== MY_DRIVE_ROOT && !isDriveId(parentId)) throw new Error('invalid folder id')
  return `'${parentId}' in parents and (mimeType='${FOLDER_MIME}' or mimeType='${SHORTCUT_MIME}') and trashed=false`
}

/** Everything directly inside any of the given folders. */
export function childrenQuery(parentIds: readonly string[]): string {
  if (parentIds.length === 0 || parentIds.length > MAX_PARENTS_PER_QUERY) throw new Error('invalid number of parents')
  for (const id of parentIds) if (!isDriveId(id)) throw new Error('invalid folder id')
  return `(${parentIds.map((id) => `'${id}' in parents`).join(' or ')}) and trashed=false`
}
