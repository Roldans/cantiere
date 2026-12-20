import type { Project } from '../model'
import { normalizeProjects } from '../storage'

// What the projects file holds. A file this version cannot read is never overwritten.
// Version 2 added the 'pages' measure: an older app would turn it back into 'size' when saving.
// Version 3 added the documents and the pages read: an older app would drop them when scanning or saving.

export const FORMAT = 'cantiere-projects'
export const VERSION = 3

export interface ProjectDocument {
  projects: Project[]
  /** When the last edit in it was made, in ms. */
  editedAt: number
}

export type Parsed = { ok: true; doc: ProjectDocument } | { ok: false; why: 'newer' | 'unreadable' }

export function writeDocument(doc: ProjectDocument): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, editedAt: doc.editedAt, projects: doc.projects })
}

export function readDocument(text: string): Parsed {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, why: 'unreadable' }
  }
  const d = raw as Record<string, unknown> | null
  if (!d || typeof d !== 'object' || d.format !== FORMAT || typeof d.version !== 'number') return { ok: false, why: 'unreadable' }
  if (d.version > VERSION) return { ok: false, why: 'newer' }
  if (!Array.isArray(d.projects)) return { ok: false, why: 'unreadable' }
  return { ok: true, doc: { projects: normalizeProjects(d.projects), editedAt: typeof d.editedAt === 'number' && Number.isFinite(d.editedAt) ? d.editedAt : 0 } }
}
