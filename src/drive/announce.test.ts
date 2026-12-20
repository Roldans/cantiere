import { describe, expect, it } from 'vitest'
import { ANNOUNCE_EVERY_MS, throttleAnnounce } from './announce'

describe('throttleAnnounce', () => {
  it('announces the first value at once and then at most once per interval', () => {
    let a = throttleAnnounce<number>(null, 'k', 1, 1000)
    expect(a).toEqual({ key: 'k', value: 1, at: 1000 })
    const seen: number[] = [a.value]
    for (let v = 2; v <= 60; v++) {
      const next = throttleAnnounce(a, 'k', v, 1000 + v * 250)
      if (next !== a) seen.push(next.value)
      a = next
    }
    expect(seen).toEqual([1, 20, 40, 60])
    expect(ANNOUNCE_EVERY_MS).toBe(5000)
  })
  it('announces a new subject at once, and a clock that went backwards does not freeze it', () => {
    const a = throttleAnnounce(null, 'folder 1', 'x', 1000)
    expect(throttleAnnounce(a, 'folder 2', 'y', 1100).value).toBe('y')
    expect(throttleAnnounce(a, 'folder 1', 'z', 500).value).toBe('z')
  })
})
