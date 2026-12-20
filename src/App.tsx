import { useState } from 'react'
import { AccountMenu } from './components/AccountMenu'
import { BLOCK_MESSAGE, failureText } from './components/driveMessages'
import { Gantt } from './components/Gantt'
import { ImportSheet } from './components/ImportSheet'
import { MEASURE_HINT } from './components/measureLabels'
import { ProjectSettings } from './components/ProjectSettings'
import { RescanAllSheet } from './components/RescanAllSheet'
import { LanguageSelector } from './components/LanguageSelector'
import { ShiftSheet } from './components/ShiftSheet'
import { SyncStatus } from './components/SyncStatus'
import { TaskForm } from './components/TaskForm'
import { useAuth } from './auth/useAuth'
import { driveBlock } from './drive/availability'
import { rescanEffect, summarizeRescan, type RescanOutcome } from './drive/rescan'
import { useDriveService } from './drive/useDriveService'
import { recomputeSchedules } from './duration'
import { useI18n } from './i18n/useI18n'
import { addDays, newId, projectRange, resolveSettings, type DurationSettings, type Project, type Task } from './model'
import { sampleProject } from './sample'
import { applyShifts, movedLaterIds, planShifts, type ShiftMove } from './shift'
import { useProjects } from './sync/useProjects'

const ZOOMS = [12, 20, 32]

export default function App() {
  const { lang, t } = useI18n()
  const auth = useAuth()
  const drive = useDriveService()
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ task: Task; isNew: boolean } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [shift, setShift] = useState<{ projectId: string; moves: ShiftMove[]; blockedNames: string[]; completedNames: string[]; heldNames: string[] } | null>(null)
  const [rescanning, setRescanning] = useState<{ projectId: string; tasks: Task[] } | null>(null)
  const [rescanNote, setRescanNote] = useState<{ projectId: string; lines: string[] } | null>(null)
  const [zoom, setZoom] = useState(() => (window.innerWidth < 700 ? 0 : 1))

  const { sync, snapshot, unsent } = useProjects(editing !== null || showSettings || shift !== null || rescanning !== null)
  const { projects } = snapshot
  const ready = snapshot.phase === 'ready'
  const setProjects = sync.update
  const current = projects.find((p) => p.id === currentId) ?? projects[0] ?? null
  const measure = current ? resolveSettings(current).measure : 'size'
  const countsPages = measure === 'pages'
  const block = driveBlock(auth, countsPages)
  const uncounted = countsPages && current ? current.tasks.filter((t) => t.driveFolderId && !t.driveStats?.pdf).length : 0
  const tellUncounted = uncounted > 0 && block === null

  // Proposes moves for the tasks that the saved edit pushed into overlap; opens nothing when there is nothing to say.
  const offerShifts = (projectId: string, saved: Task[], seeds: string[], settings: DurationSettings) => {
    if (seeds.length === 0) return
    const plan = planShifts(saved, seeds, settings)
    if (plan.moves.length + plan.blocked.length + plan.completed.length + plan.held.length === 0) return
    const names = new Map(saved.map((t) => [t.id, t.name]))
    const nameOf = (id: string) => names.get(id) ?? id
    setShift({
      projectId,
      moves: plan.moves,
      blockedNames: plan.blocked.map(nameOf),
      completedNames: plan.completed.map(nameOf),
      heldNames: plan.held.map(nameOf),
    })
  }

  const applyPlan = () => {
    if (!shift) return
    const { projectId, moves } = shift
    updateProject(projectId, (p) => ({ ...p, tasks: applyShifts(p.tasks, moves) }))
    setShift(null)
  }

  const updateProject = (id: string, fn: (p: Project) => Project) =>
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...fn(p), updatedAt: new Date().toISOString() } : p)))

  const addProject = (p: Project) => {
    setProjects((ps) => [...ps, p])
    setShift(null)
    setCurrentId(p.id)
  }

  const createProject = () => {
    const name = window.prompt(t('project.namePrompt'))?.trim()
    if (name) addProject({ id: newId(), name, tasks: [], updatedAt: new Date().toISOString() })
  }

  const renameProject = () => {
    if (!current) return
    const name = window.prompt(t('project.renamePrompt'), current.name)?.trim()
    if (name) updateProject(current.id, (p) => ({ ...p, name }))
  }

  const deleteProject = () => {
    if (!current || !window.confirm(t('project.confirmDelete', { name: current.name }))) return
    setProjects((ps) => ps.filter((p) => p.id !== current.id))
    setShift(null)
    setCurrentId(null)
  }

  const newTask = () => {
    if (!current) return
    const range = projectRange(current.tasks)
    const start = range ? addDays(range.end, 1) : new Date().toISOString().slice(0, 10)
    setEditing({ isNew: true, task: { id: newId(), name: '', start, end: addDays(start, 4), progress: 0, dependsOn: [], fixedDates: true } })
  }

  const saveTask = (task: Task) => {
    if (!current) return
    const before = current.tasks
    const after = before.some((t) => t.id === task.id) ? before.map((t) => (t.id === task.id ? task : t)) : [...before, task]
    updateProject(current.id, (p) => ({ ...p, tasks: after }))
    setEditing(null)
    offerShifts(current.id, after, movedLaterIds(before, after), resolveSettings(current))
  }

  const startRescanAll = () => {
    if (!current || block) return
    setRescanNote(null)
    setRescanning({ projectId: current.id, tasks: current.tasks.filter((t) => t.driveFolderId) })
  }

  // The sheet blocked every edit while it ran. Stats are applied by task id and folder id to the latest tasks,
  // and dates move only if the user agrees once, for the automatic tasks that were scanned in this run.
  const finishRescanAll = (outcome: RescanOutcome) => {
    const run = rescanning
    setRescanning(null)
    if (!run || !current || current.id !== run.projectId) return
    if (outcome.stopped) {
      const kind = outcome.stopped
      setRescanNote({ projectId: current.id, lines: [kind === 'cancelled' ? t('drive.all.cancelled') : failureText(t, kind, 0, true)] })
      return
    }
    const settings = resolveSettings(current)
    const before = current.tasks
    const effect = rescanEffect(before, outcome.results, settings)
    const recalc = effect.changed > 0 && window.confirm(t('drive.all.recalc', { count: effect.changed }))
    const after = recalc ? effect.recomputed : effect.withStats
    updateProject(current.id, (p) => {
      const latest = rescanEffect(p.tasks, outcome.results, settings)
      return { ...p, tasks: recalc ? latest.recomputed : latest.withStats }
    })
    const { done, failedCount, failedNames } = summarizeRescan(outcome, run.tasks)
    setRescanNote({
      projectId: current.id,
      lines: [
        ...(done > 0 ? [t('drive.all.done', { count: done })] : []),
        ...(failedCount > 0 ? [t('drive.all.failed', { count: failedCount, names: failedNames.join(', ') })] : []),
      ],
    })
    if (recalc) offerShifts(current.id, after, movedLaterIds(before, after), settings)
  }

  const saveSettings = (settings: DurationSettings, recalculate: boolean) => {
    if (!current) return
    const before = current.tasks
    const after = recalculate ? recomputeSchedules(before, settings).tasks : before
    updateProject(current.id, (p) => ({ ...p, settings, tasks: after }))
    setShowSettings(false)
    if (recalculate) offerShifts(current.id, after, movedLaterIds(before, after), resolveSettings({ settings }))
  }

  const deleteTask = (id: string) => {
    if (!current) return
    updateProject(current.id, (p) => ({
      ...p,
      tasks: p.tasks.filter((t) => t.id !== id).map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== id) })),
    }))
    setEditing(null)
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1 tabIndex={-1} data-auth-focus="app">Cantiere</h1>
        <LanguageSelector />
        <AccountMenu unsent={unsent} />
        {projects.length > 0 && (
          <select value={current?.id ?? ''} onChange={(e) => { setShift(null); setCurrentId(e.target.value) }} aria-label={t('project.selectLabel')}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        <button onClick={createProject} disabled={!ready}>{t('project.add')}</button>
      </header>
      <SyncStatus sync={sync} snapshot={snapshot} />

      {!current ? ready && (
        <section className="welcome">
          <h2>{t('welcome.title')}</h2>
          <p>{t('welcome.intro')}</p>
          <div className="actions">
            <button className="primary" onClick={createProject}>{t('welcome.create')}</button>
            <button onClick={() => addProject(sampleProject(lang))}>{t('welcome.sample')}</button>
          </div>
        </section>
      ) : (
        <main inert={!ready}>
          <div className="toolbar">
            <button className="primary" onClick={newTask}>{t('toolbar.addTask')}</button>
            <div className="zoom" role="group" aria-label={t('zoom.label')}>
              <button onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0} aria-label={t('zoom.out')}>−</button>
              <button onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoom === ZOOMS.length - 1} aria-label={t('zoom.in')}>+</button>
            </div>
            <span className="spacer" />
            {current.tasks.some((t) => t.driveFolderId) && (
              <button onClick={startRescanAll} disabled={block !== null || rescanning !== null}>{t('drive.all.button')}</button>
            )}
            <button onClick={() => setShowSettings(true)}>{t('toolbar.settings')}</button>
            <button className="link" onClick={renameProject}>{t('toolbar.rename')}</button>
            <button className="link danger" onClick={deleteProject}>{t('toolbar.delete')}</button>
          </div>
          {rescanNote && rescanNote.projectId === current.id && rescanNote.lines.length > 0 && (
            <div className="notice rescan-note" role="status">
              {rescanNote.lines.map((l) => <p key={l}>{l}</p>)}
              <button className="link" onClick={() => setRescanNote(null)}>{t('common.close')}</button>
            </div>
          )}
          <Gantt tasks={current.tasks} dayWidth={ZOOMS[zoom]} onSelect={(task) => setEditing({ task, isNew: false })} />
          {current.tasks.some((t) => t.driveFolderId) && (
            <p className="hint">
              {t(MEASURE_HINT[measure])}
            </p>
          )}
          {tellUncounted && <p className="hint">{t('hint.uncounted', { count: uncounted })}</p>}
          {block && current.tasks.some((t) => t.driveFolderId) && (
            <p className="hint">
              {t(BLOCK_MESSAGE[block])}{' '}
              {block === 'files' && (
                <button disabled={auth.busy || auth.gis !== 'ready'} onClick={() => auth.signIn({ consent: true, files: true })}>{t('drive.grantFiles')}</button>
              )}
            </p>
          )}
        </main>
      )}

      {editing && current && (
        <TaskForm
          task={editing.task}
          isNew={editing.isNew}
          settings={resolveSettings(current)}
          drive={drive}
          others={current.tasks.filter((t) => t.id !== editing.task.id)}
          onSave={saveTask}
          onDelete={deleteTask}
          onClose={() => setEditing(null)}
        />
      )}
      {ready && snapshot.offer.length > 0 && <ImportSheet projects={snapshot.offer} onAnswer={(add) => sync.answerOffer(add)} />}
      {rescanning && <RescanAllSheet drive={drive} tasks={rescanning.tasks} pages={countsPages} onFinish={finishRescanAll} />}
      {shift && current && shift.projectId === current.id && (
        <ShiftSheet moves={shift.moves} blockedNames={shift.blockedNames} completedNames={shift.completedNames} heldNames={shift.heldNames} onApply={applyPlan} onClose={() => setShift(null)} />
      )}
      {showSettings && current && (
        <ProjectSettings
          settings={resolveSettings(current)}
          tasks={current.tasks}
          onSave={saveSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  )
}
