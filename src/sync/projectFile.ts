import { DRIVE_UPLOAD_API, type DriveClient } from '../drive/client'
import { DriveHttpError, IncompleteResultError, MalformedResponseError } from '../drive/errors'
import { isDriveId } from '../drive/query'

// The app's own files in the hidden appDataFolder of the signed-in user: the projects and one previous version.
// Knows nothing about what is inside them.

export const FILE_NAME = 'cantiere-projects.json'
export const BACKUP_NAME = `${FILE_NAME}.bak`

export interface FileInfo {
  id: string
  /** Drive's modifiedTime. Only compared for equality, to notice a version written by somebody else. */
  modified: string
}

export interface ProjectFile {
  /** The projects file, or null when there is none yet. */
  find(signal?: AbortSignal): Promise<FileInfo | null>
  read(id: string, signal?: AbortSignal): Promise<string>
  /** Overwrites the given file, or creates it when there is none. */
  write(existing: FileInfo | null, text: string, signal?: AbortSignal): Promise<FileInfo>
  /** Replaces the single previous version kept next to the projects file. */
  backup(text: string, signal?: AbortSignal): Promise<void>
}

const FIELDS = 'id,modifiedTime'

function toInfo(raw: unknown): FileInfo {
  const f = raw as { id?: unknown; modifiedTime?: unknown } | null
  if (!f || !isDriveId(f.id) || typeof f.modifiedTime !== 'string' || !f.modifiedTime) throw new MalformedResponseError('bad file')
  return { id: f.id, modified: f.modifiedTime }
}

/** One multipart request, so a file never exists without its content. The boundary cannot occur: JSON text from JSON.stringify has no raw line breaks. */
function multipart(name: string, text: string) {
  const boundary = 'cantiere-part'
  const part = (body: string) => `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n`
  const metadata = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' })
  return { type: `multipart/related; boundary=${boundary}`, body: `${part(metadata)}${part(text)}--${boundary}--` }
}

export function createProjectFile(client: DriveClient): ProjectFile {
  async function findByName(name: string, signal?: AbortSignal): Promise<FileInfo | null> {
    const page = (await client.requestJson({
      path: '/files',
      query: { spaces: 'appDataFolder', q: `name='${name}' and trashed=false`, orderBy: 'modifiedTime desc', pageSize: 10, fields: `incompleteSearch,files(${FIELDS})` },
      signal,
    })) as { files?: unknown; incompleteSearch?: unknown } | null
    if (!page || !Array.isArray(page.files)) throw new MalformedResponseError('no file list')
    // "None" must be certain: a wrong answer here would start a second file.
    if (page.incompleteSearch === true) throw new IncompleteResultError()
    return page.files.length > 0 ? toInfo(page.files[0]) : null
  }

  async function create(name: string, text: string, signal?: AbortSignal): Promise<FileInfo> {
    const { type, body } = multipart(name, text)
    return toInfo(await client.requestJson({
      base: DRIVE_UPLOAD_API,
      path: '/files',
      method: 'POST',
      query: { uploadType: 'multipart', fields: FIELDS },
      headers: { 'Content-Type': type },
      body,
      signal,
    }))
  }

  async function put(name: string, existing: FileInfo | null, text: string, signal?: AbortSignal): Promise<FileInfo> {
    if (!existing) return create(name, text, signal)
    try {
      return toInfo(await client.requestJson({
        base: DRIVE_UPLOAD_API,
        path: `/files/${existing.id}`,
        method: 'PATCH',
        query: { uploadType: 'media', fields: FIELDS },
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: text,
        signal,
      }))
    } catch (e) {
      // Deleted since it was found (the user can clear an app's hidden data in Drive's settings).
      if (e instanceof DriveHttpError && e.kind === 'notFound') return create(name, text, signal)
      throw e
    }
  }

  return {
    find: (signal) => findByName(FILE_NAME, signal),
    read: (id, signal) => client.requestText({ path: `/files/${id}`, query: { alt: 'media' }, signal }),
    write: (existing, text, signal) => put(FILE_NAME, existing, text, signal),
    async backup(text, signal) {
      await put(BACKUP_NAME, await findByName(BACKUP_NAME, signal), text, signal)
    },
  }
}
