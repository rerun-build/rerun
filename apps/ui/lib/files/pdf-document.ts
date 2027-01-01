import type { PDFDocumentProxy } from 'pdfjs-dist'

type PdfLoad = { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> }

type PdfSource = { url: string; firstPageOnly?: boolean } | { data: ArrayBuffer }
type PdfJs = typeof import('pdfjs-dist')

const RANGE_BYTES = 65_536

export function openPdfDocument(source: PdfSource): PdfLoad {
    const reads = new AbortController()
    let destroyTask: () => Promise<void> = async () => {}
    const destroy = () => {
        reads.abort()
        return destroyTask()
    }
    const promise = (async () => {
        const pdfjs = await import('pdfjs-dist')
        const input = 'url' in source && source.firstPageOnly ? await readByRanges(pdfjs, source.url, reads.signal, destroy) : source
        if (reads.signal.aborted) throw new Error('PDF closed before it opened')
        // The bundler only ships a worker it sees built this way; a bare `workerSrc` URL hands
        // pdf.js a module chunk it cannot start.
        const worker = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' })
        const task = pdfjs.getDocument({ ...input, worker: pdfjs.PDFWorker.create({ port: worker }) })
        destroyTask = async () => {
            await task.destroy()
            worker.terminate()
        }
        return task.promise
    })()
    return { promise, destroy }
}

// pdf.js only reads by ranges a file whose answer carries a Content-Length, which Next strips from every
// route: left to itself it downloads the whole file for one page. The size comes from Content-Range instead.
async function readByRanges(pdfjs: PdfJs, url: string, signal: AbortSignal, onFailure: () => Promise<void>) {
    const read = async (begin: number, end: number) => {
        const res = await fetch(url, { signal, headers: { Range: `bytes=${begin}-${end - 1}` } })
        if (!res.ok) throw new Error(`PDF refused (${res.status})`)
        return { bytes: new Uint8Array(await res.arrayBuffer()), size: Number(res.headers.get('Content-Range')?.split('/')[1] ?? 0) }
    }
    const { bytes, size } = await read(0, RANGE_BYTES)
    if (size <= bytes.byteLength) return { data: bytes }

    class RangeTransport extends pdfjs.PDFDataRangeTransport {
        override requestDataRange(begin: number, end: number) {
            // The transport has no way to report a failed read: closing the document rejects whoever waits for it.
            read(begin, end).then(range => this.onDataRange(begin, range.bytes), onFailure)
        }
    }
    return { range: new RangeTransport(size, bytes), rangeChunkSize: RANGE_BYTES, disableAutoFetch: true, disableStream: true }
}
