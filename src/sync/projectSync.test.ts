import { describe, expect, it } from 'vitest'
import { createTestClient, json, settle, TOKEN, until } from '../drive/fakeDrive'
import type { Project } from '../model'
import { PROJECTS_KEY, type ProjectStore } from '../storage'
import { cacheKey, createCache, LEGACY_DONE_KEY } from './cache'
import { readDocument, writeDocument } from './document'
import { BACKUP_NAME, createProjectFile, FILE_NAME } from './projectFile'
import { createProjectSync } from './projectSync'

const project = (id: string, name = id): Project => ({ id, name, tasks: [], updatedAt: '2027-01-01T00:00:00.000Z' })
const names = (ps: Project[]) => ps.map((p) => p.name)
const rename = (name: string) => (ps: Project[]) => ps.map((p, i) => (i === 0 ? { ...p, name } : p))

interface Stored { id: string; name: string; text: string; modifiedTime: string }

/** One account's appDataFolder behind a fake fetch, shared by every "device" in a test. */
function createAppData() {
  const files: Stored[] = []
  const log: string[] = []
  let clock = 0
  const ctl = { files, log, fail: null as null | ((method: string, url: URL) => Response | undefined | 'offline'), hold: null as null | Promise<void> }
  const stamp = () => new Date(Date.UTC(2027, 0, 1) + ++clock * 1000).toISOString()
  const put = (name: string, text: string) => {
    const found = files.find((f) => f.name === name)
    if (found) Object.assign(found, { text, modifiedTime: stamp() })
    else files.push({ id: `file-id-${String(files.length + 1).padStart(4, '0')}`, name, text, modifiedTime: stamp() })
    return files.find((f) => f.name === name)!
  }
  const info = (f: Stored) => json({ id: f.id, modifiedTime: f.modifiedTime })
  const missing = () => json({ error: { errors: [{ reason: 'notFound' }] } }, 404)
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    const method = init?.method ?? 'GET'
    log.push(`${method} ${url.pathname.replace(/^\/(upload\/)?drive\/v3/, '')}`)
    if (url.toString().includes(TOKEN)) throw new Error('token in a URL')
    const failure = ctl.fail?.(method, url)
    if (failure === 'offline') throw new TypeError('offline')
    if (failure) return failure
    if (ctl.hold && method !== 'GET') await ctl.hold
    const id = /\/files\/(.+)$/.exec(url.pathname)?.[1]
    if (method === 'POST') {
      const [, meta, text] = String(init?.body).split(/(?:^|\r\n)--cantiere-part/).map((p) => p.split('\r\n\r\n')[1])
      const { name, parents } = JSON.parse(meta) as { name: string; parents: string[] }
      if (parents[0] !== 'appDataFolder') throw new Error('outside appDataFolder')
      return info(put(name, text))
    }
    if (id) {
      const f = files.find((x) => x.id === id)
      if (!f) return missing()
      if (method === 'PATCH') return info(put(f.name, String(init?.body)))
      return new Response(f.text)
    }
    if (url.searchParams.get('spaces') !== 'appDataFolder') throw new Error('searched outside appDataFolder')
    const name = /name='([^']+)'/.exec(url.searchParams.get('q') ?? '')?.[1]
    return json({ files: files.filter((f) => f.name === name).map(({ id, modifiedTime }) => ({ id, modifiedTime })) })
  }) as unknown as typeof fetch
  const text = (name: string) => files.find((f) => f.name === name)?.text
  const doc = (name = FILE_NAME) => {
    const parsed = readDocument(text(name) ?? '')
    return parsed.ok ? names(parsed.doc.projects) : null
  }
  return { ...ctl, ctl, fetch: fetchFn, put, text, doc }
}

type AppData = ReturnType<typeof createAppData>

const memory = () => {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

function device(drive: AppData, storage = memory(), clock = { now: 1000 }, getToken: () => string | null = () => TOKEN) {
  const timers: Array<{ fn: () => void; live: boolean }> = []
  const { client } = createTestClient(drive, { getToken })
  const unused: ProjectStore = { load: async () => { throw new Error('local store used') }, save: async () => { throw new Error('local store used') } }
  const sync = createProjectSync({
    remote: { file: createProjectFile(client), cache: createCache(storage, 'ada') },
    local: unused,
    now: () => clock.now,
    setTimer: (fn) => {
      const t = { fn, live: true }
      timers.push(t)
      return t
    },
    clearTimer: (h) => void ((h as { live: boolean }).live = false),
  })
  const tick = () => timers.filter((t) => t.live).forEach((t) => { t.live = false; t.fn() })
  const at = () => sync.getSnapshot()
  return {
    sync, storage, clock, at, tick,
    live: () => timers.filter((t) => t.live).length,
    open: async () => { sync.start(); await until(() => at().phase !== 'loading') },
    saved: async () => { tick(); await until(() => at().save === 'saved' || at().save === 'failed') },
    cached: () => JSON.parse(storage.data.get(cacheKey('ada')) ?? 'null') as { dirty: boolean; projects: Project[] } | null,
  }
}

const withProjects = (...ps: Project[]) => {
  const drive = createAppData()
  drive.put(FILE_NAME, writeDocument({ projects: ps, editedAt: 500 }))
  return drive
}

describe('opening', () => {
  it('shows the device copy at once, cannot be edited until Drive answers, then shows Drive', async () => {
    const drive = withProjects(project('p1', 'From Drive'))
    const storage = memory()
    createCache(storage, 'ada').write({ projects: [project('p1', 'Old copy')], editedAt: 1, dirty: false, seen: 'old' })
    const d = device(drive, storage)
    d.sync.start()
    expect(d.at()).toMatchObject({ phase: 'loading' })
    expect(names(d.at().projects)).toEqual(['Old copy'])
    d.sync.update(rename('Too early'))
    expect(names(d.at().projects)).toEqual(['Old copy'])
    await until(() => d.at().phase === 'ready')
    expect(names(d.at().projects)).toEqual(['From Drive'])
    expect(d.at().save).toBe('saved')
    expect(d.live()).toBe(0)
  })
  it('a new user starts empty and writes nothing', async () => {
    const drive = createAppData()
    const d = device(drive)
    await d.open()
    expect(d.at()).toMatchObject({ phase: 'ready', projects: [], save: 'saved' })
    expect(drive.files).toEqual([])
  })
  it('without a connection nothing can be edited, and trying again recovers', async () => {
    const drive = withProjects(project('p1'))
    drive.ctl.fail = () => 'offline'
    const d = device(drive)
    await d.open()
    expect(d.at()).toMatchObject({ phase: 'failed', problem: 'network' })
    d.sync.update(() => [project('x')])
    expect(d.at().projects).toEqual([])
    drive.ctl.fail = null
    d.sync.resume()
    await until(() => d.at().phase === 'ready')
    expect(names(d.at().projects)).toEqual(['p1'])
  })
  it.each([['newer', JSON.stringify({ format: 'cantiere-projects', version: 99, projects: [] })], ['unreadable', '{"broken'], ['unreadable', '[]'], ['unreadable', '']])(
    'a %s file stops the app and is left untouched',
    async (problem, text) => {
      const drive = createAppData()
      drive.put(FILE_NAME, text)
      const d = device(drive)
      await d.open()
      expect(d.at()).toMatchObject({ phase: 'failed', problem })
      expect(drive.text(FILE_NAME)).toBe(text)
      expect(drive.log.every((l) => l.startsWith('GET'))).toBe(true)
    },
  )
  it('stopping ignores the answer that was on its way, and it can start again', async () => {
    const d = device(withProjects(project('p1')))
    d.sync.start()
    d.sync.stop()
    await d.open()
    expect(names(d.at().projects)).toEqual(['p1'])
  })
})

describe('saving', () => {
  it('waits for the last edit, sends once, and survives reopening on another device', async () => {
    const drive = createAppData()
    const d = device(drive)
    await d.open()
    d.sync.update(() => [project('p1', 'A')])
    d.sync.update(rename('Ünïcode "quoted"\n--cantiere-part'))
    expect(d.at().save).toBe('pending')
    expect(d.live()).toBe(1)
    expect(d.cached()).toMatchObject({ dirty: true })
    await d.saved()
    expect(drive.log.filter((l) => !l.startsWith('GET'))).toEqual(['POST /files'])
    expect(d.cached()).toMatchObject({ dirty: false })
    const other = device(drive)
    await other.open()
    expect(names(other.at().projects)).toEqual(['Ünïcode "quoted"\n--cantiere-part'])
  })
  it('keeps the version the session started from as the backup, not the one from seconds ago', async () => {
    const drive = withProjects(project('p1', 'Yesterday'))
    const d = device(drive)
    await d.open()
    for (const name of ['One', 'Two']) {
      d.sync.update(rename(name))
      await d.saved()
    }
    expect(drive.doc()).toEqual(['Two'])
    expect(drive.doc(BACKUP_NAME)).toEqual(['Yesterday'])
  })
  it('overwrites nothing when the backup cannot be written', async () => {
    const drive = withProjects(project('p1', 'Precious'))
    const d = device(drive)
    await d.open()
    drive.ctl.fail = (method) => (method === 'POST' ? json({}, 500) : undefined)
    d.sync.update(rename('New'))
    await d.saved()
    expect(d.at().save).toBe('failed')
    expect(drive.doc()).toEqual(['Precious'])
  })
  it('an edit made while a save is running is sent next', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    let release = () => {}
    drive.ctl.hold = new Promise((r) => (release = r))
    d.sync.update(rename('First'))
    d.tick()
    await until(() => drive.log.some((l) => l.startsWith('POST')))
    d.sync.update(rename('Second'))
    drive.ctl.hold = null
    release()
    await until(() => d.at().save === 'pending')
    expect(d.cached()).toMatchObject({ dirty: true })
    await d.saved()
    expect(drive.doc()).toEqual(['Second'])
  })
  it('a failed save keeps the edit on the device, and trying again sends it', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    drive.ctl.fail = () => 'offline'
    d.sync.update(rename('Kept'))
    await d.saved()
    expect(d.at()).toMatchObject({ phase: 'ready', save: 'failed', problem: 'network' })
    expect(names(d.cached()!.projects)).toEqual(['Kept'])
    drive.ctl.fail = null
    d.sync.resume()
    await until(() => d.at().save === 'saved')
    expect(drive.doc()).toEqual(['Kept'])
  })
  it('edits made after the session expired are sent when it is renewed', async () => {
    const drive = withProjects(project('p1'))
    let token: string | null = TOKEN
    const d = device(drive, memory(), { now: 1000 }, () => token)
    await d.open()
    token = null
    d.sync.update(rename('While expired'))
    await d.saved()
    expect(d.at()).toMatchObject({ save: 'failed', problem: 'auth' })
    expect(drive.doc()).toEqual(['p1'])
    token = TOKEN
    d.sync.resume()
    await until(() => d.at().save === 'saved')
    expect(drive.doc()).toEqual(['While expired'])
  })
  it('leaving the page sends at once what was waiting, and nothing otherwise', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    const before = drive.log.length
    d.sync.flush()
    await settle(() => drive.log.length)
    expect(drive.log.length).toBe(before)
    d.sync.update(rename('Quick'))
    d.sync.flush()
    await until(() => d.at().save === 'saved')
    expect(drive.doc()).toEqual(['Quick'])
  })
  it('writes the file again when it was deleted from Drive', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    drive.files.length = 0
    d.sync.update(rename('Back'))
    await d.saved()
    expect(drive.doc()).toEqual(['Back'])
  })
})

describe('an unsent edit from an earlier visit', () => {
  const closedWithUnsent = async (drive: AppData, now: number) => {
    const d = device(drive, memory(), { now })
    await d.open()
    d.sync.update(rename('Unsent'))
    d.sync.stop()
    return d.storage
  }
  it('is sent on the next visit', async () => {
    const drive = withProjects(project('p1', 'Base'))
    const d = device(drive, await closedWithUnsent(drive, 1000))
    await d.open()
    expect(names(d.at().projects)).toEqual(['Unsent'])
    await d.saved()
    expect(drive.doc()).toEqual(['Unsent'])
  })
  it('loses to a later edit from another device, and goes to the backup', async () => {
    const drive = withProjects(project('p1', 'Base'))
    const storage = await closedWithUnsent(drive, 1000)
    drive.put(FILE_NAME, writeDocument({ projects: [project('p1', 'Later')], editedAt: 2000 }))
    const d = device(drive, storage)
    await d.open()
    expect(names(d.at().projects)).toEqual(['Later'])
    expect(d.at().save).toBe('saved')
    expect(drive.doc()).toEqual(['Later'])
    expect(drive.doc(BACKUP_NAME)).toEqual(['Unsent'])
  })
  it('wins over an earlier edit from another device, which goes to the backup', async () => {
    const drive = withProjects(project('p1', 'Base'))
    const storage = await closedWithUnsent(drive, 3000)
    drive.put(FILE_NAME, writeDocument({ projects: [project('p1', 'Earlier')], editedAt: 2000 }))
    const d = device(drive, storage)
    await d.open()
    await d.saved()
    expect(drive.doc()).toEqual(['Unsent'])
    expect(drive.doc(BACKUP_NAME)).toEqual(['Earlier'])
  })
})

describe('coming back to an open page', () => {
  const fromPhone = (drive: AppData) => drive.put(FILE_NAME, writeDocument({ projects: [project('p1', 'From phone')], editedAt: 9000 }))
  it('picks up what another device saved', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    fromPhone(drive)
    d.sync.resume()
    await until(() => names(d.at().projects)[0] === 'From phone')
    expect(d.at()).toMatchObject({ phase: 'ready', save: 'saved' })
  })
  it('does not reload when nothing changed', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    const before = d.at().projects
    drive.log.length = 0
    d.sync.resume()
    await settle(() => drive.log.length)
    expect(drive.log).toEqual(['GET /files'])
    expect(d.at().projects).toBe(before)
  })
  it('waits for an open form to close', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    fromPhone(drive)
    d.sync.setEditing(true)
    d.sync.resume()
    await settle(() => [drive.log.length, d.at().phase])
    expect(names(d.at().projects)).toEqual(['p1'])
    d.sync.setEditing(false)
    await until(() => names(d.at().projects)[0] === 'From phone')
  })
  it('a save over a version this device never saw backs that version up first', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    d.sync.update(rename('One'))
    await d.saved()
    fromPhone(drive)
    d.sync.update(rename('Two'))
    await d.saved()
    expect(drive.doc()).toEqual(['Two'])
    expect(drive.doc(BACKUP_NAME)).toEqual(['From phone'])
  })
  it('never saves over a file from a newer version of the app', async () => {
    const drive = withProjects(project('p1'))
    const d = device(drive)
    await d.open()
    const text = JSON.stringify({ format: 'cantiere-projects', version: 99, projects: [] })
    drive.put(FILE_NAME, text)
    d.sync.update(rename('Old app'))
    await d.saved()
    expect(d.at()).toMatchObject({ save: 'failed', problem: 'newer' })
    expect(drive.text(FILE_NAME)).toBe(text)
  })
})

describe('projects from before Drive', () => {
  const withLegacy = (...ps: Project[]) => {
    const storage = memory()
    storage.setItem(PROJECTS_KEY, JSON.stringify(ps))
    return storage
  }
  it('are added to what Drive has, once, and the originals stay in the browser', async () => {
    const drive = withProjects(project('p1', 'In Drive'))
    const storage = withLegacy(project('p1', 'Same id'), project('p2', 'Only here'))
    const d = device(drive, storage)
    await d.open()
    expect(names(d.at().offer)).toEqual(['Only here'])
    d.sync.answerOffer(true)
    expect(storage.getItem(LEGACY_DONE_KEY)).toBeNull()
    await d.saved()
    expect(drive.doc()).toEqual(['In Drive', 'Only here'])
    expect(storage.getItem(LEGACY_DONE_KEY)).toBe('true')
    expect(storage.getItem(PROJECTS_KEY)).toContain('Only here')
    expect(createCache(storage, 'another account').legacy()).toEqual([])
  })
  it('"not now" sends nothing, does not ask again in this visit, and asks on the next one', async () => {
    const drive = createAppData()
    const d = device(drive, withLegacy(project('p2')))
    await d.open()
    d.sync.answerOffer(false)
    drive.put(FILE_NAME, writeDocument({ projects: [project('p1')], editedAt: 9000 }))
    d.sync.resume()
    await until(() => d.at().projects.length === 1 && d.at().phase === 'ready')
    expect(d.at().offer).toEqual([])
    expect(drive.doc()).toEqual(['p1'])
    const next = device(drive, d.storage)
    await next.open()
    expect(names(next.at().offer)).toEqual(['p2'])
  })
})

describe('accounts and local-only mode', () => {
  it('each account has its own copy on the device', () => {
    const storage = memory()
    createCache(storage, 'ada').write({ projects: [project('p1')], editedAt: 1, dirty: true, seen: null })
    expect(createCache(storage, 'bob').read()).toBeNull()
    expect(names(createCache(storage, 'ada').read()!.projects)).toEqual(['p1'])
  })
  it('damaged or missing browser storage reads as no copy', () => {
    const storage = memory()
    storage.setItem(cacheKey('ada'), '{oops')
    expect(createCache(storage, 'ada').read()).toBeNull()
    const none = createCache(null, 'ada')
    none.write({ projects: [], editedAt: 1, dirty: false, seen: null })
    expect([none.read(), none.legacy()]).toEqual([null, []])
  })
  it('without Drive the browser store is the store', async () => {
    const writes: string[][] = []
    const sync = createProjectSync({
      remote: null,
      local: { load: async () => [project('p1')], save: async (ps) => void writes.push(names(ps)) },
      now: () => 0,
      setTimer: () => { throw new Error('no timer expected') },
      clearTimer: () => {},
    })
    sync.start()
    await until(() => sync.getSnapshot().phase === 'ready')
    sync.update(rename('Local'))
    expect(writes).toEqual([['Local']])
    expect(sync.getSnapshot()).toMatchObject({ save: 'local', offer: [] })
  })
})
