import type { Project } from './model'

// Storage seam. Today: this browser only. Next: Google Drive appDataFolder as the source of truth,
// with this local copy kept as a fast-start cache.

export interface ProjectStore {
  load(): Promise<Project[]>
  save(projects: Project[]): Promise<void>
}

const KEY = 'cantiere.projects.v1'

export const localStore: ProjectStore = {
  async load() {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as Project[]) : []
    } catch {
      return []
    }
  },
  async save(projects) {
    try {
      localStorage.setItem(KEY, JSON.stringify(projects))
    } catch {
      // Storage unavailable (private mode, quota): keep working in memory.
    }
  },
}
