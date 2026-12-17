import { describe, expect, it } from 'vitest'
import { createGisLoader, GIS_SRC, GisLoadError, type Oauth2Api } from './gis'

function setup(timeoutMs = 1000) {
  const scripts: Array<{ src: string; async: boolean; onload: (() => void) | null; onerror: (() => void) | null; removed?: boolean; remove: () => void }> = []
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = []
  let api: Oauth2Api | undefined
  const load = createGisLoader({
    doc: {
      createElement: () => {
        const s = { src: '', async: false, onload: null, onerror: null, removed: false, remove() { s.removed = true } }
        scripts.push(s)
        return s
      },
      head: { appendChild: () => undefined },
    },
    getApi: () => api,
    timeoutMs,
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t },
    clearTimer: (h) => { (h as { live: boolean }).live = false },
  })
  return { load, scripts, timers, setApi: (a: Oauth2Api | undefined) => { api = a } }
}
const fakeApi = { initTokenClient: () => ({ requestAccessToken: () => undefined }) } as Oauth2Api

describe('createGisLoader', () => {
  it('injects the Google script once, even for concurrent calls', async () => {
    const h = setup()
    const a = h.load()
    const b = h.load()
    expect(h.scripts).toHaveLength(1)
    expect(h.scripts[0].src).toBe(GIS_SRC)
    expect(h.scripts[0].async).toBe(true)
    h.setApi(fakeApi)
    h.scripts[0].onload!()
    expect(await a).toBe(fakeApi)
    expect(await b).toBe(fakeApi)
    expect(h.timers[0].live).toBe(false)
  })
  it('does not inject again when the API is already there', async () => {
    const h = setup()
    h.setApi(fakeApi)
    expect(await h.load()).toBe(fakeApi)
    expect(h.scripts).toHaveLength(0)
  })
  it('rejects on a script error, then allows a clean retry', async () => {
    const h = setup()
    const first = h.load()
    h.scripts[0].onerror!()
    await expect(first).rejects.toBeInstanceOf(GisLoadError)
    expect(h.scripts[0].removed).toBe(true)
    const second = h.load()
    expect(h.scripts).toHaveLength(2)
    h.setApi(fakeApi)
    h.scripts[1].onload!()
    expect(await second).toBe(fakeApi)
  })
  it('rejects on timeout', async () => {
    const h = setup(250)
    const p = h.load()
    expect(h.timers[0].ms).toBe(250)
    h.timers[0].fn()
    await expect(p).rejects.toBeInstanceOf(GisLoadError)
  })
  it('rejects when the script loads without the oauth2 API', async () => {
    const h = setup()
    const p = h.load()
    h.scripts[0].onload!()
    await expect(p).rejects.toBeInstanceOf(GisLoadError)
  })
})
