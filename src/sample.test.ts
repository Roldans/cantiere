import { describe, expect, it } from 'vitest'
import { sampleProject } from './sample'

describe('sampleProject languages', () => {
  const today = '2027-01-06'
  const en = sampleProject('en', today)
  const it_ = sampleProject('it', today)
  const shape = (p: typeof en) => p.tasks.map((t) => ({
    start: t.start, end: t.end, progress: t.progress, fixed: t.fixedDates, stats: t.driveStats && { f: t.driveStats.fileCount, b: t.driveStats.totalBytes },
  }))
  it('gives the same dates, durations and folder sizes', () => {
    expect(shape(en)).toEqual(shape(it_))
    expect(en.tasks.map((t) => t.dependsOn.length)).toEqual(it_.tasks.map((t) => t.dependsOn.length))
  })
  it('writes English names for en and the current Italian names for it', () => {
    expect(en.name).toBe('Example · Altarpiece')
    expect(en.tasks.map((t) => t.name)).toEqual(['Initial photographic documentation', 'Diagnostic investigations', 'Consolidation', 'Cleaning', 'Filling and retouching', 'Final report'])
    expect(it_.name).toBe('Esempio · Pala d’altare')
    expect(it_.client).toBe('Parrocchia (esempio)')
    expect(it_.location).toBe('Roma')
    expect(it_.tasks.map((t) => t.name)).toEqual(['Documentazione fotografica iniziale', 'Indagini diagnostiche', 'Consolidamento', 'Pulitura', 'Stuccatura e reintegrazione', 'Relazione finale'])
    expect(it_.tasks.filter((t) => t.driveFolderName).map((t) => t.driveFolderName)).toEqual(['Foto stato di fatto', 'Indagini', 'Relazione'])
  })
})
