import { describe, expect, it } from 'vitest'
import { translate } from './translate'

describe('translate', () => {
  it('interpolates parameters and localises numbers', () => {
    expect(translate('en', 'project.confirmDelete', { name: 'Chapel' })).toBe('Delete the project "Chapel" and all its tasks?')
    expect(translate('it', 'project.confirmDelete', { name: 'Cappella' })).toBe('Eliminare il cantiere "Cappella" e tutte le sue attività?')
    expect(translate('en', 'task.progress', { percent: 45 })).toBe('Progress: 45%')
    expect(translate('en', 'drive.files', { count: 12345 })).toBe('12,345 files')
    expect(translate('it', 'drive.files', { count: 12345 })).toBe('12.345 file')
  })
  it('does not treat user text as a placeholder', () => {
    expect(translate('en', 'project.confirmDelete', { name: '{count}' })).toContain('"{count}"')
  })
  it('picks plural forms for 0, 1, 2 and 21 in both languages', () => {
    const en = [0, 1, 2, 21].map((count) => translate('en', 'drive.files', { count }))
    expect(en).toEqual(['0 files', '1 file', '2 files', '21 files'])
    const it = [0, 1, 2, 21].map((count) => translate('it', 'shift.title', { count }))
    expect(it).toEqual(['Spostare le attività successive?', "Spostare l'attività successiva?", 'Spostare le attività successive?', 'Spostare le attività successive?'])
    expect([0, 1, 2].map((count) => translate('en', 'shift.title', { count }))).toEqual(['Move the next tasks?', 'Move the next task?', 'Move the next tasks?'])
  })
  it('throws for a missing parameter, an unknown key and a plural without count (outside production)', () => {
    const loose = translate as unknown as (l: string, k: string, p?: Record<string, unknown>) => string
    expect(() => loose('en', 'project.confirmDelete', {})).toThrow()
    expect(() => loose('en', 'no.such.key')).toThrow()
    expect(() => loose('en', 'drive.files', {})).toThrow()
  })
})
