import { describe, expect, it } from 'vitest'
import { gateView, showSwitchStatus } from './gate'

describe('gateView', () => {
  it('shows only the sign-in screen without a session', () => {
    expect(gateView({ status: 'signedOut', accountKey: null })).toEqual({ showApp: false, notice: null, appKey: '' })
  })
  it('mounts the app when signed in, with no notice', () => {
    expect(gateView({ status: 'signedIn', accountKey: 'p1' })).toEqual({ showApp: true, notice: null, appKey: 'p1' })
  })
  it('keeps the app mounted when expired, with the banner', () => {
    expect(gateView({ status: 'expired', accountKey: 'p1' })).toEqual({ showApp: true, notice: 'expired', appKey: 'p1' })
  })
  it('keeps the same app key from signed in to expired and back, so open forms survive a renewal', () => {
    const keys = (['signedIn', 'expired', 'signedIn'] as const).map((status) => gateView({ status, accountKey: 'p1' }).appKey)
    expect(new Set(keys).size).toBe(1)
  })
  it('gives another account a different app key, so the app remounts', () => {
    expect(gateView({ status: 'signedIn', accountKey: 'p2' }).appKey).not.toBe(gateView({ status: 'expired', accountKey: 'p1' }).appKey)
  })
  it('runs local-only mode as today, with a notice', () => {
    expect(gateView({ status: 'local', accountKey: null })).toEqual({ showApp: true, notice: 'local', appKey: 'local' })
  })
  it('shows switch status only for a signed-in session that is busy or has an error', () => {
    expect(showSwitchStatus({ status: 'signedIn', busy: true, error: null })).toBe(true)
    expect(showSwitchStatus({ status: 'signedIn', busy: false, error: 'cancelled' })).toBe(true)
    expect(showSwitchStatus({ status: 'signedIn', busy: false, error: null })).toBe(false)
    expect(showSwitchStatus({ status: 'expired', busy: true, error: 'popup' })).toBe(false)
    expect(showSwitchStatus({ status: 'signedOut', busy: true, error: 'popup' })).toBe(false)
  })
})
