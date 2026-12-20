import { failureKind } from '../drive/errors'
import type { Project } from '../model'
import type { ProjectStore } from '../storage'
import type { SyncCache } from './cache'
import { readDocument, writeDocument } from './document'
import type { ProjectFile } from './projectFile'

// Keeps one account's projects in step with Drive. No React and no browser globals. Rules that matter:
// - Nothing can be edited until Drive has answered once ('ready'); until then the device's copy is only shown.
// - Every edit is in the device's copy at once and marked unsent until Drive confirms it, so a closed tab,
//   an expired session or a lost connection never loses it.
// - Last edit wins. Before the first write of a session, and whenever Drive holds a version this device has not
//   seen, the version about to be replaced goes to the backup file first. If that fails, nothing is overwritten.
// - A file this version of the app cannot read is never overwritten.

export type SyncProblem = 'auth' | 'network' | 'rate' | 'newer' | 'unreadable' | 'other'

export interface SyncSnapshot {
  /** 'loading' and 'failed' show the device's copy, if any, without letting it be edited. */
  phase: 'loading' | 'ready' | 'failed'
  projects: Project[]
  /** 'local' when there is no Drive (local-only mode). */
  save: 'local' | 'saved' | 'pending' | 'saving' | 'failed'
  problem: SyncProblem | null
  /** Projects from before Drive that the user may add. */
  offer: Project[]
}

export interface SyncDeps {
  /** Null in local-only mode: then `local` is the store. */
  remote: { file: ProjectFile; cache: SyncCache } | null
  local: ProjectStore
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

export interface ProjectSync {
  getSnapshot(): SyncSnapshot
  subscribe(listener: () => void): () => void
  start(): void
  stop(): void
  update(change: (projects: Project[]) => Project[]): void
  /** The session was renewed, the page came back, or the user pressed "Try again": send, reload or look for news. */
  resume(): void
  /** Send pending edits without waiting. */
  flush(): void
  /** While a form is open the projects under it must not be replaced. */
  setEditing(editing: boolean): void
  answerOffer(add: boolean): void
}

export const SAVE_DELAY_MS = 2_000

class FileProblem extends Error {
  readonly why: 'newer' | 'unreadable'
  constructor(why: 'newer' | 'unreadable') {
    super(`Projects file: ${why}`)
    this.why = why
  }
}

function problemOf(e: unknown): SyncProblem {
  if (e instanceof FileProblem) return e.why
  const kind = failureKind(e)
  return kind === 'auth' || kind === 'network' || kind === 'rate' ? kind : 'other'
}

export function createProjectSync(deps: SyncDeps): ProjectSync {
  const { remote } = deps
  let snap: SyncSnapshot = { phase: 'loading', projects: [], save: remote ? 'saved' : 'local', problem: null, offer: [] }
  let ctrl = new AbortController()
  let editedAt = 0
  let dirty = false
  let seen: string | null = null
  let backedUp = false
  let importing = false
  let declined = false
  let editing = false
  let checkLater = false
  /** One Drive conversation at a time: a load, a check or a save. */
  let busy = false
  let timer: unknown = null
  const listeners = new Set<() => void>()

  const set = (patch: Partial<SyncSnapshot>) => {
    snap = { ...snap, ...patch }
    for (const l of [...listeners]) l()
  }
  const remember = () => remote?.cache.write({ projects: snap.projects, editedAt, dirty, seen })
  const stopTimer = () => {
    if (timer !== null) deps.clearTimer(timer)
    timer = null
  }
  const schedule = () => {
    stopTimer()
    timer = deps.setTimer(() => {
      timer = null
      void push()
    }, SAVE_DELAY_MS)
  }

  async function load() {
    if (!remote || busy) return
    const { file, cache } = remote
    const { signal } = ctrl
    busy = true
    set({ phase: 'loading', problem: null })
    try {
      const info = await file.find(signal)
      const text = info ? await file.read(info.id, signal) : null
      if (signal.aborted) return
      const parsed = text === null ? null : readDocument(text)
      if (parsed && !parsed.ok) throw new FileProblem(parsed.why)
      const theirs = parsed?.doc ?? null
      const changed = (info?.modified ?? null) !== seen
      // Without a file, what this device has is all there is, so it goes up again.
      const keepOurs = theirs === null ? snap.projects.length > 0 : dirty && (!changed || editedAt >= theirs.editedAt)
      let projects = snap.projects
      if (keepOurs) {
        // `seen` stays as it was: the save then notices Drive's version and backs it up first.
        dirty = true
      } else {
        if (dirty && theirs) await file.backup(writeDocument({ projects, editedAt }), signal)
        if (signal.aborted) return
        dirty = false
        seen = info?.modified ?? null
        editedAt = theirs?.editedAt ?? 0
        projects = theirs?.projects ?? []
      }
      const have = new Set(projects.map((p) => p.id))
      set({ phase: 'ready', projects, save: dirty ? 'pending' : 'saved', offer: declined ? [] : cache.legacy().filter((p) => !have.has(p.id)) })
      remember()
      if (dirty) schedule()
    } catch (e) {
      if (!signal.aborted) set({ phase: 'failed', problem: problemOf(e) })
    } finally {
      if (ctrl.signal === signal) busy = false
    }
  }

  async function push() {
    if (!remote || !dirty || snap.phase !== 'ready') return
    if (busy) return schedule()
    const { file, cache } = remote
    const { signal } = ctrl
    busy = true
    stopTimer()
    const sent = snap.projects
    const sentAt = editedAt
    set({ save: 'saving', problem: null })
    try {
      const info = await file.find(signal)
      if (info && (!backedUp || info.modified !== seen)) {
        const previous = await file.read(info.id, signal)
        const parsed = readDocument(previous)
        if (!parsed.ok) throw new FileProblem(parsed.why)
        await file.backup(previous, signal)
        // A retry after a failed write must not back up again, so this version now counts as seen.
        seen = info.modified
      }
      backedUp = true
      if (signal.aborted) return
      const written = await file.write(info, writeDocument({ projects: sent, editedAt: sentAt }), signal)
      if (signal.aborted) return
      seen = written.modified
      dirty = snap.projects !== sent
      if (importing && !dirty) {
        importing = false
        cache.legacyDone()
      }
      remember()
      set({ save: dirty ? 'pending' : 'saved' })
      if (dirty) schedule()
    } catch (e) {
      if (!signal.aborted) set({ save: 'failed', problem: problemOf(e) })
    } finally {
      if (ctrl.signal === signal) busy = false
    }
  }

  /** Picks up what another device saved meanwhile. */
  async function check() {
    if (!remote || busy || dirty || snap.phase !== 'ready') return
    if (editing) {
      checkLater = true
      return
    }
    const { signal } = ctrl
    busy = true
    let stale = false
    try {
      const info = await remote.file.find(signal)
      stale = (info?.modified ?? null) !== seen
    } catch {
      // Only a look: the next save or sign-in reports a real problem.
    } finally {
      if (ctrl.signal === signal) busy = false
    }
    if (signal.aborted || !stale || dirty) return
    if (editing) checkLater = true
    else await load()
  }

  function update(change: (projects: Project[]) => Project[]) {
    if (snap.phase !== 'ready') return
    const projects = change(snap.projects)
    if (projects === snap.projects) return
    if (!remote) {
      set({ projects })
      void deps.local.save(projects)
      return
    }
    editedAt = deps.now()
    dirty = true
    set({ projects, save: snap.save === 'saving' ? 'saving' : 'pending' })
    remember()
    schedule()
  }

  return {
    getSnapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    start() {
      ctrl = new AbortController()
      busy = false
      if (!remote) {
        const { signal } = ctrl
        void deps.local.load().then((projects) => {
          if (!signal.aborted) set({ phase: 'ready', projects })
        })
        return
      }
      const cached = remote.cache.read()
      if (cached) {
        ;({ editedAt, dirty, seen } = cached)
        snap = { ...snap, projects: cached.projects }
      }
      void load()
    },
    stop() {
      ctrl.abort()
      stopTimer()
    },
    update,
    resume() {
      if (snap.phase === 'failed') void load()
      else if (dirty) void push()
      else void check()
    },
    flush() {
      if (timer !== null) void push()
    },
    setEditing(value) {
      editing = value
      if (editing || !checkLater) return
      checkLater = false
      void check()
    },
    answerOffer(add) {
      const { offer } = snap
      declined = !add
      set({ offer: [] })
      if (!add || offer.length === 0) return
      importing = true
      const have = new Set(snap.projects.map((p) => p.id))
      update((ps) => [...ps, ...offer.filter((p) => !have.has(p.id))])
    },
  }
}
