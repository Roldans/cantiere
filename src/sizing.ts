import type { DriveStats, Task } from './model'

// A task linked to a Drive folder gets a thicker bar the more (and the larger) files the folder holds.
// Log scale, so a folder with 500 photos is visibly bigger than one with 50 without dwarfing everything.
// Sizes are relative to the biggest linked folder in the same project.

export const BAR_MIN = 14
export const BAR_MAX = 40

export function folderScore(stats: DriveStats | undefined): number {
  if (!stats) return 0
  const mb = stats.totalBytes / 1_048_576
  return Math.log2(1 + stats.fileCount) + Math.log2(1 + mb)
}

/** Bar thickness in px for each task id. Unlinked tasks get the minimum. */
export function barHeights(tasks: Task[]): Map<string, number> {
  const max = Math.max(0, ...tasks.map((t) => folderScore(t.driveStats)))
  const out = new Map<string, number>()
  for (const t of tasks) {
    const s = folderScore(t.driveStats)
    out.set(t.id, max > 0 ? BAR_MIN + (BAR_MAX - BAR_MIN) * (s / max) : BAR_MIN)
  }
  return out
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}
