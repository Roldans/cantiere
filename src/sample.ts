import { addDays, newId, type Project, type Task } from './model'
import { addWorkingDays, nextWorkingDay } from './duration'
import type { Lang, MessageKey } from './i18n'
import { translate } from './i18n/translate'

// Invented demo project (no real client data). Folder sizes are invented and follow the default rule
// (20 MB per working day, rounded up), so the linked tasks are automatic and match their folders.
// Every task starts on a working day right after its dependency ends, whatever weekday "today" is.
const MB = 1_048_576

type SampleKey = Extract<MessageKey, `sample.${string}`>

// The names are written in the language active now and are never retranslated afterwards (stored data stays as typed).
export function sampleProject(lang: Lang, today = new Date().toISOString().slice(0, 10)): Project {
  const t = (key: SampleKey) => translate(lang, key)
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
  add(t('sample.task1'), 5, 100, { name: t('sample.folder1'), files: 64, mb: 98 }) // 4.9 -> 5
  add(t('sample.task2'), 3, 80, { name: t('sample.folder2'), files: 24, mb: 52 }) // 2.6 -> 3
  add(t('sample.task3'), 8, 0)
  add(t('sample.task4'), 10, 0)
  add(t('sample.task5'), 9, 0)
  add(t('sample.task6'), 2, 0, { name: t('sample.folder6'), files: 3, mb: 31 }) // 1.55 -> 2
  return {
    id: newId(), name: t('sample.name'), client: t('sample.client'), location: t('sample.location'),
    tasks, updatedAt: new Date().toISOString(),
  }
}
