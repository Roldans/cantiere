import { addDays, newId, type Project, type Task } from './model'
import { addWorkingDays, nextWorkingDay } from './duration'

// Invented demo project (no real client data). Folder sizes are invented and follow the default rule
// (20 MB per working day, rounded up), so the linked tasks are automatic and match their folders.
// Every task starts on a working day right after its dependency ends, whatever weekday "today" is.
const MB = 1_048_576

export function sampleProject(today = new Date().toISOString().slice(0, 10)): Project {
  const checkedAt = new Date().toISOString()
  const tasks: Task[] = []
  const cursor = nextWorkingDay(addDays(today, -12))
  const add = (name: string, days: number, progress: number, folder?: { name: string; files: number; mb: number }) => {
    const prev = tasks.at(-1)
    const start = prev ? nextWorkingDay(addDays(prev.end, 1)) : cursor
    const task: Task = {
      id: newId(), name, start, end: addWorkingDays(start, days), progress, dependsOn: prev ? [prev.id] : [], fixedDates: true,
    }
    if (folder) {
      task.driveFolderId = 'demo'
      task.fixedDates = false
      task.driveFolderName = folder.name
      task.driveStats = { fileCount: folder.files, totalBytes: Math.round(folder.mb * MB), checkedAt }
    }
    tasks.push(task)
  }
  add('Documentazione fotografica iniziale', 5, 100, { name: 'Foto stato di fatto', files: 64, mb: 98 }) // 4.9 -> 5
  add('Indagini diagnostiche', 3, 80, { name: 'Indagini', files: 24, mb: 52 }) // 2.6 -> 3
  add('Consolidamento', 8, 0)
  add('Pulitura', 10, 0)
  add('Stuccatura e reintegrazione', 9, 0)
  add('Relazione finale', 2, 0, { name: 'Relazione', files: 3, mb: 31 }) // 1.55 -> 2
  return {
    id: newId(), name: 'Esempio · Pala d’altare', client: 'Parrocchia (esempio)', location: 'Roma',
    tasks, updatedAt: new Date().toISOString(),
  }
}
