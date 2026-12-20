import { describe, expect, it } from 'vitest'
import { driveBlock } from './availability'

describe('driveBlock', () => {
  it('names the reason Drive cannot be used', () => {
    expect(driveBlock({ status: 'local', canReadFolders: false })).toBe('local')
    expect(driveBlock({ status: 'signedOut', canReadFolders: false })).toBe('signedOut')
    expect(driveBlock({ status: 'expired', canReadFolders: true })).toBe('expired')
    expect(driveBlock({ status: 'signedIn', canReadFolders: false })).toBe('scope')
  })
  it('is free when signed in with folder access', () => {
    expect(driveBlock({ status: 'signedIn', canReadFolders: true })).toBeNull()
  })
})
