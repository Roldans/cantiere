import { describe, expect, it } from 'vitest'
import { parseFolderInput } from './link'

const ID = '1AbC_dEf-GhIjKlMnOpQrStUv'

describe('parseFolderInput', () => {
  it('reads every accepted form', () => {
    const forms = [
      `https://drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com/drive/folders/${ID}?usp=sharing`,
      `https://drive.google.com/drive/folders/${ID}/`,
      `https://drive.google.com/drive/u/0/folders/${ID}`,
      `https://drive.google.com/drive/u/12/folders/${ID}?usp=drive_link`,
      `https://drive.google.com/drive/mobile/folders/${ID}`,
      `https://drive.google.com/drive/u/1/mobile/folders/${ID}`,
      `https://drive.google.com/open?id=${ID}`,
      `  https://drive.google.com/drive/folders/${ID}  `,
      ID,
    ]
    for (const f of forms) expect(parseFolderInput(f), f).toEqual({ kind: 'id', id: ID })
  })
  it('keeps a valid resourcekey and drops a malformed one', () => {
    expect(parseFolderInput(`https://drive.google.com/drive/folders/${ID}?resourcekey=0-AbC_d-9`)).toEqual({ kind: 'id', id: ID, resourceKey: '0-AbC_d-9' })
    expect(parseFolderInput(`https://drive.google.com/open?id=${ID}&resourcekey=0-Ab`)).toEqual({ kind: 'id', id: ID, resourceKey: '0-Ab' })
    expect(parseFolderInput(`https://drive.google.com/drive/folders/${ID}?resourcekey=a,b/c`)).toEqual({ kind: 'id', id: ID })
  })
  it('recognises a link to a file', () => {
    expect(parseFolderInput(`https://drive.google.com/file/d/${ID}/view`)).toEqual({ kind: 'file' })
    expect(parseFolderInput(`https://drive.google.com/document/d/${ID}/edit`)).toEqual({ kind: 'file' })
  })
  it('rejects look-alike hosts, other schemes, userinfo, ports and garbage', () => {
    const bad = [
      `https://drive.google.com.evil.test/drive/folders/${ID}`,
      `https://evil.test/drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com@evil.test/drive/folders/${ID}`,
      `https://user:pw@drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com:8443/drive/folders/${ID}`,
      `http://drive.google.com/drive/folders/${ID}`,
      `https://docs.google.com/drive/folders/${ID}`,
      `https://notdrive.google.com/drive/folders/${ID}`,
      `javascript:alert(1)//drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com/drive/folders/${ID}/extra`,
      'https://drive.google.com/drive/folders/short',
      "https://drive.google.com/drive/folders/abc'def_ghijk",
      'https://drive.google.com/drive/my-drive',
      'https://drive.google.com/open?id=',
      `https://drive.google.com/open?id=${ID}/../x`,
      '', '   ', 'hello world', 'folder', `${ID} ${ID}`,
    ]
    for (const b of bad) expect(parseFolderInput(b), b).toEqual({ kind: 'invalid' })
  })
})
