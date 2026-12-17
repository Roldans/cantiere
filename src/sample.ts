import { addDays, newId, type Project, type Task } from './model'

// Invented demo project (no real client data). Drive stats are fake, to show how bar size works.
export function sampleProject(today = new Date().toISOString().slice(0, 10)): Project {
  const mk = (name: string, offset: number, len: number, progress: number, extra: Partial<Task> = {}): Task => ({
    id: newId(), name, start: addDays(today, offset), end: addDays(today, offset + len - 1), progress, dependsOn: [], ...extra,
  })
  const doc = mk('Documentazione fotografica iniziale', -10, 4, 100, {
    driveFolderId: 'demo', driveFolderName: 'Foto stato di fatto',
    driveStats: { fileCount: 320, totalBytes: 2.4e9, checkedAt: new Date().toISOString() },
  })
  const diag = mk('Indagini diagnostiche', -6, 6, 80, {
    driveFolderId: 'demo', driveFolderName: 'Indagini',
    driveStats: { fileCount: 24, totalBytes: 1.8e8, checkedAt: new Date().toISOString() },
  })
  const cons = mk('Consolidamento', 1, 8, 0)
  const pul = mk('Pulitura', 10, 10, 0)
  const stu = mk('Stuccatura e reintegrazione', 21, 9, 0)
  const rel = mk('Relazione finale', 31, 4, 0, {
    driveFolderId: 'demo', driveFolderName: 'Relazione',
    driveStats: { fileCount: 3, totalBytes: 6e6, checkedAt: new Date().toISOString() },
  })
  diag.dependsOn = [doc.id]
  cons.dependsOn = [diag.id]
  pul.dependsOn = [cons.id]
  stu.dependsOn = [pul.id]
  rel.dependsOn = [stu.id]
  return {
    id: newId(), name: 'Esempio · Pala d’altare', client: 'Parrocchia (esempio)', location: 'Roma',
    tasks: [doc, diag, cons, pul, stu, rel], updatedAt: new Date().toISOString(),
  }
}
