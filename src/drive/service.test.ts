import { describe, expect, it } from 'vitest'
import { FolderNotFoundError, FolderRejectedError } from './errors'
import { createFakeDrive, createTestClient, files, fid, FOLDER, PDF, SHORTCUT, type FakeItem } from './fakeDrive'
import { createDriveService } from './service'

const ROOT = fid('root')
const make = (items: FakeItem[], serverPage?: number) => {
  const fake = createFakeDrive({ items, serverPage })
  return { fake, service: createDriveService(createTestClient(fake).client) }
}

describe('getFolder', () => {
  it('returns the id and name of a folder', async () => {
    const { service } = make([{ id: ROOT, name: 'Cartella', mimeType: FOLDER }])
    expect(await service.getFolder(ROOT)).toEqual({ id: ROOT, name: 'Cartella' })
  })
  it('rejects a file, a folder in the bin, a missing id and an id that cannot be real', async () => {
    const { service } = make([{ id: ROOT, name: 'x', mimeType: PDF }, { id: fid('bin'), name: 'y', mimeType: FOLDER, trashed: true }])
    await expect(service.getFolder(ROOT)).rejects.toMatchObject({ problem: 'notFolder' })
    await expect(service.getFolder(fid('bin'))).rejects.toMatchObject({ problem: 'trashed' })
    await expect(service.getFolder(fid('missing'))).rejects.toMatchObject({ kind: 'notFound' })
    await expect(service.getFolder('demo')).rejects.toBeInstanceOf(FolderNotFoundError)
  })
  it('follows a shortcut to a folder one hop and refuses one that points elsewhere', async () => {
    const target = fid('target')
    const items: FakeItem[] = [
      { id: target, name: 'Real', mimeType: FOLDER },
      { id: fid('sc'), name: 'Link', mimeType: SHORTCUT, shortcutDetails: { targetId: target, targetMimeType: FOLDER } },
      { id: fid('scfile'), name: 'Link2', mimeType: SHORTCUT, shortcutDetails: { targetId: fid('somefile'), targetMimeType: PDF } },
      { id: fid('chain'), name: 'Chain', mimeType: SHORTCUT, shortcutDetails: { targetId: fid('sc'), targetMimeType: SHORTCUT } },
    ]
    const { service } = make(items)
    expect(await service.getFolder(fid('sc'))).toEqual({ id: target, name: 'Real' })
    await expect(service.getFolder(fid('scfile'))).rejects.toBeInstanceOf(FolderRejectedError)
    await expect(service.getFolder(fid('chain'))).rejects.toBeInstanceOf(FolderRejectedError)
  })
  it('sends a remembered resource key for that id only', async () => {
    const { service, fake } = make([{ id: ROOT, name: 'x', mimeType: FOLDER }])
    service.resourceKeys.set(ROOT, '0-abc')
    await service.getFolder(ROOT)
    expect(fake.log[0].headers['X-Goog-Drive-Resource-Keys']).toBe(`${ROOT}/0-abc`)
  })
})

describe('listing and searching', () => {
  const items: FakeItem[] = [
    { id: fid('f1'), name: 'Alpha', mimeType: FOLDER, parents: [ROOT] },
    { id: fid('f2'), name: "L'arte", mimeType: FOLDER, parents: [ROOT] },
    { id: fid('sc'), name: 'Link to folder', mimeType: SHORTCUT, parents: [ROOT], shortcutDetails: { targetId: fid('t1'), targetMimeType: FOLDER, targetResourceKey: '0-rk' } },
    { id: fid('sf'), name: 'Link to file', mimeType: SHORTCUT, parents: [ROOT], shortcutDetails: { targetId: fid('t2'), targetMimeType: PDF } },
    ...files(ROOT, 3, 'file'),
  ]
  it('browsing shows folders and shortcuts to folders only, and remembers a shortcut target key', async () => {
    const { service } = make(items)
    const page = await service.listFolders(ROOT)
    expect(page.entries).toEqual([
      { id: fid('f1'), name: 'Alpha', shortcut: false },
      { id: fid('f2'), name: "L'arte", shortcut: false },
      { id: fid('t1'), name: 'Link to folder', shortcut: true },
    ])
    expect(service.resourceKeys.get(fid('t1'))).toBe('0-rk')
  })
  it('paging goes through nextPageToken', async () => {
    const { service } = make(items, 2)
    const first = await service.listFolders(ROOT)
    expect(first.nextPageToken).toBeTruthy()
    const second = await service.listFolders(ROOT, { pageToken: first.nextPageToken })
    expect(first.entries.length + second.entries.length).toBeGreaterThan(0)
  })
  it('a search with a quote and a backslash sends an escaped query', async () => {
    const { service, fake } = make(items)
    const page = await service.searchFolders("L'arte")
    expect(page.entries.map((e) => e.name)).toEqual(["L'arte"])
    expect(fake.queries()[0]).toContain("name contains 'L\\'arte'")
    await service.searchFolders('a\\b')
    expect(fake.queries()[1]).toContain("name contains 'a\\\\b'")
  })
  it('browse refuses an id that is not valid before sending anything', () => {
    const { service, fake } = make(items)
    expect(() => service.listFolders("x' or 'y")).toThrow()
    expect(fake.log).toHaveLength(0)
  })
})
