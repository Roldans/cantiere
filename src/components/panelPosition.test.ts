import { describe, expect, it } from 'vitest'
import { panelOffset } from './panelPosition'

const place = (left: number, right: number, width: number, viewport: number) => {
  const off = panelOffset(left, right, width, viewport)
  return { l: left + off, r: left + off + Math.min(width, viewport - 16) }
}

describe('panelOffset', () => {
  it('right-aligns to the trigger when there is room', () => {
    expect(place(100, 276, 224, 1280)).toEqual({ l: 52, r: 276 })
  })
  it('stays inside the left edge when the trigger is at the far left', () => {
    const p = place(16, 120, 224, 360)
    expect(p.l).toBeGreaterThanOrEqual(8)
    expect(p.r).toBeLessThanOrEqual(352)
  })
  it('stays inside the right edge when the trigger is at the far right', () => {
    const p = place(200, 344, 224, 360)
    expect(p.r).toBeLessThanOrEqual(352)
    expect(p.l).toBeGreaterThanOrEqual(8)
  })
  it('shrinks to the viewport when the panel is wider than it', () => {
    const p = place(16, 100, 500, 360)
    expect(p).toEqual({ l: 8, r: 352 })
  })
})
