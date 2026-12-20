import type { PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { DriveAbortError } from './errors'
import type { CountPdf } from './pdfPages'

// The one place that knows pdf.js. It is loaded on first use, so people who do not count pages never download it.
// The legacy build is used because it also runs on phones a few years old.

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

export const RANGE_CHUNK = 65_536
/** Smaller files are read in one request: asking for parts would take longer. */
export const WHOLE_FILE_MAX = 4 * RANGE_CHUNK

// What pdf.js throws about the file itself. Any other error is ours or the network's and must not be hidden.
const BAD_FILE = new Set(['PasswordException', 'InvalidPDFException', 'FormatError', 'UnknownErrorException'])

export function createPdfCounter(load: () => Promise<PdfJs>): CountPdf {
  let lib: Promise<PdfJs> | null = null
  let worker: PDFWorker | null = null

  return async (size, read, signal) => {
    // A failed load is forgotten, so that trying again can work.
    lib ??= load().catch((e) => {
      lib = null
      throw e
    })
    const pdfjs = await lib
    if (signal.aborted) throw new DriveAbortError()
    worker ??= new pdfjs.PDFWorker()

    let fail: (e: unknown) => void = () => {}
    const failed = new Promise<never>((_, reject) => (fail = reject))
    failed.catch(() => undefined)
    const onAbort = () => fail(new DriveAbortError())
    signal.addEventListener('abort', onAbort, { once: true })

    const common = { worker, verbosity: 0 }
    let task: ReturnType<PdfJs['getDocument']> | null = null
    try {
      if (size <= WHOLE_FILE_MAX) {
        task = pdfjs.getDocument({ ...common, data: await read(0, size) })
      } else {
        const range = new pdfjs.PDFDataRangeTransport(size, null)
        // pdf.js has no way to hear that a part failed, so the failure ends the count from outside.
        range.requestDataRange = (begin: number, end: number) => {
          read(begin, end).then((chunk) => range.onDataRange(begin, chunk), fail)
        }
        task = pdfjs.getDocument({ ...common, range, rangeChunkSize: RANGE_CHUNK, disableAutoFetch: true, disableStream: true })
      }
      const { numPages } = await Promise.race([task.promise, failed])
      return numPages > 0 ? numPages : null
    } catch (e) {
      if (e instanceof Error && BAD_FILE.has(e.name)) return null
      throw e
    } finally {
      signal.removeEventListener('abort', onAbort)
      task?.promise.catch(() => undefined)
      await task?.destroy().catch(() => undefined)
    }
  }
}

export const browserPdfCounter = createPdfCounter(async () => {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
})
