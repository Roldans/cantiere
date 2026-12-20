import { describe, expect, it } from 'vitest'
import { driveBlock } from './availability'

describe('driveBlock', () => {
  it('names the reason Drive cannot be used', () => {
    expect(driveBlock({ status: 'local', canReadFolders: false, canReadFiles: false }, true)).toBe('local')
    expect(driveBlock({ status: 'signedOut', canReadFolders: false, canReadFiles: false }, true)).toBe('signedOut')
    expect(driveBlock({ status: 'expired', canReadFolders: true, canReadFiles: false }, true)).toBe('expired')
    expect(driveBlock({ status: 'signedIn', canReadFolders: false, canReadFiles: false }, true)).toBe('scope')
  })
  it('is free when signed in with folder access', () => {
    expect(driveBlock({ status: 'signedIn', canReadFolders: true, canReadFiles: false }, false)).toBeNull()
  })
  it('asks for file access only when pages are counted', () => {
    expect(driveBlock({ status: 'signedIn', canReadFolders: true, canReadFiles: false }, true)).toBe('files')
    expect(driveBlock({ status: 'signedIn', canReadFolders: true, canReadFiles: true }, true)).toBeNull()
  })
})
