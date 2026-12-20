import { useCallback, useEffect, useRef, useState } from 'react'
import { failureKind, FolderNotFoundError, FolderRejectedError } from '../drive/errors'
import { parseFolderInput } from '../drive/link'
import { EMPTY_FEED, feedError, feedFailed, feedFor, feedLoaded, feedLoading, type FeedError, type FeedState } from '../drive/folderFeed'
import { provisionalKey } from '../drive/resourceKeys'
import { MY_DRIVE_ROOT } from '../drive/query'
import type { DriveService, FolderPage, FolderRef } from '../drive/service'
import type { MessageKey } from '../i18n'
import { useI18n } from '../i18n/useI18n'

interface Props {
  drive: DriveService
  onPick: (folder: FolderRef) => void
  onClose: () => void
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const SEARCH_DELAY_MS = 300

const FEED_MESSAGE: Record<FeedError, MessageKey> = { load: 'drive.pick.err.load', auth: 'drive.pick.err.auth', rate: 'drive.pick.err.rate' }

/** Pages of folders for one key. A new key throws away the old pages and any request still running. */
function useFeed(key: string | null, fetchPage: (pageToken: string | undefined, signal: AbortSignal) => Promise<FolderPage>) {
  const [state, setState] = useState<FeedState>({ ...EMPTY_FEED, key: null })
  const ctrl = useRef<AbortController | null>(null)
  const fetchRef = useRef(fetchPage)
  const lastToken = useRef<string | undefined>(undefined)
  useEffect(() => {
    fetchRef.current = fetchPage
  })

  const load = useCallback((pageToken: string | undefined, c: AbortController) => {
    if (key === null) return
    ctrl.current = c
    lastToken.current = pageToken
    fetchRef.current(pageToken, c.signal).then(
      (page) => {
        if (c.signal.aborted) return
        setState((f) => feedLoaded(f, key, pageToken, page))
      },
      (e) => {
        if (c.signal.aborted) return
        setState((f) => feedFailed(f, key, e))
      },
    )
  }, [key])

  // The first page of a new key announces nothing: a key the state does not match reads as loading.
  useEffect(() => {
    load(undefined, new AbortController())
    return () => ctrl.current?.abort()
  }, [load])

  // Show more and Try again run from a click, so they can say "loading" right away.
  const again = (pageToken: string | undefined) => {
    if (key === null) return
    ctrl.current?.abort()
    setState((f) => feedLoading(f, key, pageToken))
    load(pageToken, new AbortController())
  }

  const feed = feedFor(state, key)
  return { feed, more: () => again(feed.next), retry: () => again(lastToken.current) }
}

type LinkError = 'invalid' | 'file' | 'notFolder' | 'notFound' | 'trashed' | FeedError
const LINK_MESSAGE: Record<LinkError, MessageKey> = {
  invalid: 'drive.link.err.invalid',
  file: 'drive.link.err.file',
  notFolder: 'drive.link.err.notFolder',
  notFound: 'drive.link.err.notFound',
  trashed: 'drive.link.err.trashed',
  ...FEED_MESSAGE,
}

export function DriveFolderPicker({ drive, onPick, onClose }: Props) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [path, setPath] = useState<FolderRef[]>([{ id: MY_DRIVE_ROOT, name: '' }])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState('')
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState<LinkError | null>(null)
  const [checking, setChecking] = useState(false)
  const check = useRef<AbortController | null>(null)
  const rollback = useRef<(() => void) | null>(null)
  const here = path[path.length - 1]

  const browse = useFeed(active ? null : `browse:${here.id}`, (pageToken, signal) => drive.listFolders(here.id, { pageToken, signal }))
  const search = useFeed(active ? `search:${active}` : null, (pageToken, signal) => drive.searchFolders(active, { pageToken, signal }))
  const shown = active ? search : browse

  useEffect(() => {
    const h = window.setTimeout(() => setActive(query.trim()), SEARCH_DELAY_MS)
    return () => window.clearTimeout(h)
  }, [query])

  useEffect(() => {
    title.current?.focus()
    return () => {
      check.current?.abort()
      rollback.current?.()
    }
  }, [])

  // Escape closes only this dialog (capture phase, so nothing underneath sees it); Tab stays inside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab' || !dialog.current) return
      const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const current = document.activeElement
      if (!dialog.current.contains(current)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && (current === first || current === title.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && current === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const choose = (f: FolderRef) => onPick({ id: f.id, name: f.name.trim() || t('drive.pick.untitled') })

  const submitLink = async () => {
    const parsed = parseFolderInput(link)
    if (parsed.kind !== 'id') return setLinkError(parsed.kind === 'file' ? 'file' : 'invalid')
    check.current?.abort()
    rollback.current?.()
    rollback.current = null
    const c = new AbortController()
    check.current = c
    setLinkError(null)
    setChecking(true)
    if (parsed.resourceKey) rollback.current = provisionalKey(drive.resourceKeys, parsed.id, parsed.resourceKey)
    try {
      const folder = await drive.getFolder(parsed.id, c.signal)
      rollback.current = null
      choose(folder)
    } catch (e) {
      if (c.signal.aborted) return
      rollback.current?.()
      rollback.current = null
      setLinkError(
        e instanceof FolderRejectedError ? e.problem : e instanceof FolderNotFoundError || failureKind(e) === 'notFound' ? 'notFound' : feedError(e),
      )
    } finally {
      if (check.current === c) {
        check.current = null
        setChecking(false)
      }
    }
  }

  const label = (f: FolderRef) => f.name.trim() || t('drive.pick.untitled')
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet picker" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="picker-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="picker-title" ref={title} tabIndex={-1}>{t('drive.pick.title')}</h2>

        <div className="picker-link">
          <label>
            {t('drive.pick.link')}
            <input value={link} inputMode="url" autoComplete="off" spellCheck={false} placeholder={t('drive.pick.linkPlaceholder')} aria-invalid={linkError !== null}
              onChange={(e) => { setLink(e.target.value); setLinkError(null) }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (!checking && link.trim()) void submitLink()
              }} />
          </label>
          <button type="button" disabled={checking || !link.trim()} onClick={() => void submitLink()}>{t('drive.pick.use')}</button>
        </div>
        {checking && <p className="muted" role="status">{t('drive.pick.checking')}</p>}
        {linkError && <p className="error" role="alert">{t(LINK_MESSAGE[linkError])}</p>}

        <label>
          {t('drive.pick.search')}
          <input value={query} type="search" autoComplete="off" placeholder={t('drive.pick.searchPlaceholder')} onChange={(e) => setQuery(e.target.value)} />
        </label>

        {!active && (
          <nav className="crumbs" aria-label={t('drive.pick.crumbs')}>
            {path.map((p, i) => (
              <button key={`${i}:${p.id}`} type="button" className="link" disabled={i === path.length - 1} aria-current={i === path.length - 1 ? 'location' : undefined}
                onClick={() => setPath(path.slice(0, i + 1))}>
                {i === 0 ? t('drive.pick.myDrive') : label(p)}
              </button>
            ))}
          </nav>
        )}

        <div className="picker-body" aria-busy={shown.feed.loading}>
          <ul className="picker-list">
            {shown.feed.entries.map((f) => (
              <li key={`${f.shortcut ? 's' : 'f'}${f.id}`}>
                {active ? (
                  <button type="button" className="picker-open" aria-label={t(f.shortcut ? 'drive.pick.chooseShortcut' : 'drive.pick.chooseNamed', { name: label(f) })} onClick={() => choose(f)}>
                    <span className="picker-name">{label(f)}</span>
                    {f.shortcut && <span className="shift-tag" aria-hidden="true">{t('drive.pick.shortcut')}</span>}
                  </button>
                ) : (
                  <>
                    <button type="button" className="picker-open" aria-label={t(f.shortcut ? 'drive.pick.openShortcut' : 'drive.pick.open', { name: label(f) })} onClick={() => setPath([...path, { id: f.id, name: label(f) }])}>
                      <span className="picker-name">{label(f)}</span>
                      {f.shortcut && <span className="shift-tag" aria-hidden="true">{t('drive.pick.shortcut')}</span>}
                    </button>
                    <button type="button" className="picker-choose" aria-label={t(f.shortcut ? 'drive.pick.chooseShortcut' : 'drive.pick.chooseNamed', { name: label(f) })} onClick={() => choose(f)}>
                      {t('drive.pick.choose')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {shown.feed.loading && <p className="muted" role="status">{t('drive.pick.loading')}</p>}
          {!shown.feed.loading && !shown.feed.error && shown.feed.entries.length === 0 && (
            <p className="muted" role="status">{active ? t('drive.pick.noResults', { query: active }) : t('drive.pick.empty')}</p>
          )}
          {shown.feed.incomplete && <p className="notice">{t('drive.pick.incomplete')}</p>}
          {shown.feed.error && (
            <p className="error" role="alert">
              {t(FEED_MESSAGE[shown.feed.error])}{' '}
              <button type="button" className="link" onClick={shown.retry}>{t('drive.pick.retry')}</button>
            </p>
          )}
          {shown.feed.next && !shown.feed.loading && !shown.feed.error && (
            <button type="button" onClick={shown.more}>{t('drive.pick.more')}</button>
          )}
        </div>

        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  )
}
