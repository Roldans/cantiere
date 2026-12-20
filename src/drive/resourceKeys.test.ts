import { describe, expect, it } from 'vitest'
import { provisionalKey, resourceKeyHeaders } from './resourceKeys'

describe('provisionalKey', () => {
  it('a failed check removes the key it added', () => {
    const keys = new Map<string, string>()
    const undo = provisionalKey(keys, 'idA', 'new')
    expect(keys.get('idA')).toBe('new')
    undo()
    expect(keys.has('idA')).toBe(false)
  })
  it('a failed check restores the key that was there before for the same id', () => {
    const keys = new Map([['idA', 'old'], ['idB', 'other']])
    provisionalKey(keys, 'idA', 'new')()
    expect(keys.get('idA')).toBe('old')
    expect(keys.get('idB')).toBe('other')
  })
  it('does not undo a key that something else replaced in the meantime', () => {
    const keys = new Map<string, string>()
    const undo = provisionalKey(keys, 'idA', 'first')
    keys.set('idA', 'second')
    undo()
    expect(keys.get('idA')).toBe('second')
  })
  it('the header carries only keys of the ids asked for', () => {
    const keys = new Map([['a', '1'], ['b', '2']])
    expect(resourceKeyHeaders(keys, ['a', 'c'])).toEqual({ 'X-Goog-Drive-Resource-Keys': 'a/1' })
    expect(resourceKeyHeaders(keys, ['c'])).toEqual({})
  })
})
