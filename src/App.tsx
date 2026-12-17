import { useEffect, useMemo, useState } from 'react'
import { AccountMenu } from './components/AccountMenu'
import { Gantt } from './components/Gantt'
import { ProjectSettings } from './components/ProjectSettings'
import { LanguageSelector } from './components/LanguageSelector'
import { ShiftSheet } from './components/ShiftSheet'
import { TaskForm } from './components/TaskForm'
import { recomputeSchedules } from './duration'
import { useI18n } from './i18n/useI18n'
import { addDays, newId, projectRange, resolveSettings, type DurationSettings, type Project, type Task } from './model'
import { sampleProject } from './sample'
import { applyShifts, movedLaterIds, planShifts, type ShiftMove } from './shift'
import { localStore } from './storage'

const ZOOMS = [12, 20, 32]

export default function App() {
  const { lang, t } = useI18n()
  const [projects, setProjects] = useState<Project[]>([])
  const [loaded, setLoaded] = useState(false)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ task: Task; isNew: boolean } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [shift, setShift] = useState<{ projectId: string; moves: ShiftMove[]; blockedNames: string[]; completedNames: string[]; heldNames: string[] } | null>(null)
  const [zoom, setZoom] = useState(() => (window.innerWidth < 700 ? 0 : 1))

  useEffect(() => {
    localStore.load().then((ps) => {
      setProjects(ps)
      setCurrentId(ps[0]?.id ?? null)
      setLoaded(true)
    })
  }, [])

  useEffect(() => {
    if (loaded) localStore.save(projects)
  }, [projects, loaded])

  const current = useMemo(() => projects.find((p) => p.id === currentId) ?? null, [projects, currentId])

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
    const rest = projects.filter((p) => p.id !== current.id)
    setProjects(rest)
    setShift(null)
    setCurrentId(rest[0]?.id ?? null)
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
        <AccountMenu />
        {projects.length > 0 && (
          <select value={currentId ?? ''} onChange={(e) => { setShift(null); setCurrentId(e.target.value) }} aria-label={t('project.selectLabel')}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        <button onClick={createProject}>{t('project.add')}</button>
      </header>

      {!loaded ? null : !current ? (
        <section className="welcome">
          <h2>{t('welcome.title')}</h2>
          <p>{t('welcome.intro')}</p>
          <div className="actions">
            <button className="primary" onClick={createProject}>{t('welcome.create')}</button>
            <button onClick={() => addProject(sampleProject(lang))}>{t('welcome.sample')}</button>
          </div>
        </section>
      ) : (
        <main>
          <div className="toolbar">
            <button className="primary" onClick={newTask}>{t('toolbar.addTask')}</button>
            <div className="zoom" role="group" aria-label={t('zoom.label')}>
              <button onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0} aria-label={t('zoom.out')}>−</button>
              <button onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoom === ZOOMS.length - 1} aria-label={t('zoom.in')}>+</button>
            </div>
            <span className="spacer" />
            <button onClick={() => setShowSettings(true)}>{t('toolbar.settings')}</button>
            <button className="link" onClick={renameProject}>{t('toolbar.rename')}</button>
            <button className="link danger" onClick={deleteProject}>{t('toolbar.delete')}</button>
          </div>
          <Gantt tasks={current.tasks} dayWidth={ZOOMS[zoom]} onSelect={(task) => setEditing({ task, isNew: false })} />
          {current.tasks.some((t) => t.driveFolderId) && (
            <p className="hint">
              {t(resolveSettings(current).measure === 'fileCount' ? 'hint.byCount' : 'hint.bySize')}
            </p>
          )}
        </main>
      )}

      {editing && current && (
        <TaskForm
          task={editing.task}
          isNew={editing.isNew}
          settings={resolveSettings(current)}
          others={current.tasks.filter((t) => t.id !== editing.task.id)}
          onSave={saveTask}
          onDelete={deleteTask}
          onClose={() => setEditing(null)}
        />
      )}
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
