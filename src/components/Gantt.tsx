import { useEffect, useMemo, useRef } from 'react'
import { addDays, daysBetween, dependencyConflicts, durationDays, projectRange, type Task } from '../model'
import { barHeights, formatBytes } from '../sizing'

interface Props {
  tasks: Task[]
  dayWidth: number
  onSelect: (task: Task) => void
  today?: string
}

const HEADER = 44
const PAD = 10
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']

export function Gantt({ tasks, dayWidth, onSelect, today = new Date().toISOString().slice(0, 10) }: Props) {
  const layout = useMemo(() => {
    const range = projectRange(tasks)
    if (!range) return null
    const start = addDays(range.start, -3)
    const days = daysBetween(start, range.end) + 8
    const heights = barHeights(tasks)
    const conflicts = dependencyConflicts(tasks)
    let y = HEADER
    const rows = tasks.map((t) => {
      const h = heights.get(t.id)!
      const rowH = h + PAD * 2
      const row = { task: t, y, rowH, barH: h, x: daysBetween(start, t.start) * dayWidth, w: durationDays(t) * dayWidth }
      y += rowH
      return row
    })
    return { start, days, rows, height: y, conflicts }
  }, [tasks, dayWidth])

  const scrollRef = useRef<HTMLDivElement>(null)
  const todayOffset = layout ? daysBetween(layout.start, today) * dayWidth : 0
  // Open centred near today, once per zoom level.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = Math.max(0, todayOffset - el.clientWidth / 3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayWidth, Boolean(layout)])

  if (!layout) return <p className="empty">Nessuna attività. Aggiungi la prima per vedere il diagramma.</p>

  const { start, days, rows, height, conflicts } = layout
  const width = days * dayWidth
  const byId = new Map(rows.map((r) => [r.task.id, r]))
  const todayX = daysBetween(start, today) * dayWidth

  const dayCells = Array.from({ length: days }, (_, i) => {
    const iso = addDays(start, i)
    const d = new Date(iso + 'T00:00:00Z')
    return { i, iso, dom: d.getUTCDate(), dow: d.getUTCDay(), month: d.getUTCMonth(), year: d.getUTCFullYear() }
  })

  return (
    <div className="gantt">
      <div className="gantt-names" style={{ paddingTop: HEADER }}>
        {rows.map((r) => (
          <button
            key={r.task.id}
            className={'gantt-name' + (conflicts.has(r.task.id) ? ' conflict' : '')}
            style={{ height: r.rowH }}
            onClick={() => onSelect(r.task)}
          >
            <span className="gantt-name-text">{r.task.name}</span>
            {r.task.driveStats && (
              <span className="gantt-name-meta">
                {r.task.driveStats.fileCount} file · {formatBytes(r.task.driveStats.totalBytes)}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="gantt-scroll" ref={scrollRef}>
        <svg width={width} height={height} role="img" aria-label="Diagramma di Gantt">
          <defs>
            <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" className="dep-head" />
            </marker>
          </defs>
          {dayCells.map((c) => (
            <g key={c.iso}>
              {(c.dow === 0 || c.dow === 6) && (
                <rect x={c.i * dayWidth} y={HEADER} width={dayWidth} height={height - HEADER} className="weekend" />
              )}
              {(c.dom === 1 || c.i === 0) && (
                <text x={c.i * dayWidth + 4} y={16} className="month-label">
                  {MONTHS[c.month]} {c.year}
                </text>
              )}
              {(dayWidth >= 18 || c.dow === 1) && (
                <text x={c.i * dayWidth + dayWidth / 2} y={36} className="day-label" textAnchor="middle">
                  {c.dom}
                </text>
              )}
              {c.dow === 1 && <line x1={c.i * dayWidth} x2={c.i * dayWidth} y1={22} y2={height} className="week-line" />}
            </g>
          ))}
          {rows.map((r) => (
            <line key={'row' + r.task.id} x1={0} x2={width} y1={r.y + r.rowH} y2={r.y + r.rowH} className="row-line" />
          ))}
          {todayX >= 0 && todayX <= width && (
            <line x1={todayX + dayWidth / 2} x2={todayX + dayWidth / 2} y1={HEADER - 6} y2={height} className="today" />
          )}
          {rows.flatMap((r) =>
            r.task.dependsOn.map((depId) => {
              const d = byId.get(depId)
              if (!d) return null
              const x1 = d.x + d.w
              const y1 = d.y + d.rowH / 2
              const x2 = r.x
              const y2 = r.y + r.rowH / 2
              const mid = x1 + 8
              return (
                <path
                  key={depId + '>' + r.task.id}
                  d={`M${x1},${y1} H${mid} V${y2} H${x2}`}
                  className={'dep' + (conflicts.has(r.task.id) ? ' conflict' : '')}
                  markerEnd="url(#arrow)"
                />
              )
            }),
          )}
          {rows.map((r) => {
            const by = r.y + (r.rowH - r.barH) / 2
            const linked = Boolean(r.task.driveFolderId)
            return (
              <g key={r.task.id} className="bar" onClick={() => onSelect(r.task)} tabIndex={0}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(r.task)}>
                <title>
                  {r.task.name} · {r.task.start} → {r.task.end}
                  {r.task.driveStats ? ` · ${r.task.driveStats.fileCount} file, ${formatBytes(r.task.driveStats.totalBytes)}` : ''}
                </title>
                <rect x={r.x + 1} y={by} width={r.w - 2} height={r.barH} rx={Math.min(6, r.barH / 2)}
                  className={'bar-bg' + (linked ? ' linked' : '') + (conflicts.has(r.task.id) ? ' conflict' : '')} />
                <rect x={r.x + 1} y={by} width={Math.max(0, (r.w - 2) * (r.task.progress / 100))} height={r.barH}
                  rx={Math.min(6, r.barH / 2)} className="bar-progress" />
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
