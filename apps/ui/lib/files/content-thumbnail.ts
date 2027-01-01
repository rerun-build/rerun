import { filePreviewKind, holdsSecrets, isCode } from '@/lib/files/preview'
import { openPdfDocument } from '@/lib/files/pdf-document'
import { parseCsv } from '@/lib/published/csv'
import { READ_LIMIT_MS, withinReadLimit } from '@/lib/reads/time-limit'
import { fileExtension, readHead, scanTextForSecrets } from '@rerun/contracts'

export type ContentThumbnail =
    | { kind: 'page'; src: string }
    | { kind: 'text'; text: string; code: boolean }
    | { kind: 'table'; rows: string[][] }

const HEAD_BYTES = 2048
const TABLE_ROWS = 12
const TABLE_COLUMNS = 3
const PAGE_PIXELS = 360
const LOCAL_PDF_MAX_BYTES = 25_000_000
const MAX_IN_FLIGHT = 3
const MAX_CACHED = 200
// What the file route lets the browser keep: past it, a report rewritten at the same path is read again.
const FRESH_MS = 60_000
const UNREADABLE_PDF = new Set(['PasswordException', 'InvalidPDFException'])

export function hasContentThumbnail(name: string): boolean {
    const kind = filePreviewKind(name)
    return kind === 'pdf' || (kind === 'text' && !holdsSecrets(name))
}

type Cached = { loading: Promise<ContentThumbnail | null>; readAt: number }

const cache = new Map<string, Cached>()
const waiting: (() => void)[] = []
let inFlight = 0

/** What stands for the file, or `null` when it holds nothing worth showing (locked, empty). Rejects when the read itself failed. */
export function loadContentThumbnail(url: string, name: string): Promise<ContentThumbnail | null> {
    const known = cache.get(url)
    if (known && Date.now() - known.readAt < FRESH_MS) return known.loading
    const entry: Cached = {
        readAt: Date.now(),
        loading: inTurn(() => (filePreviewKind(name) === 'pdf' ? readFirstPage(url) : readTextHead(url, name))).catch(error => {
            // A dropped connection or a machine asleep says nothing about the file: it is read again.
            if (cache.get(url) === entry) cache.delete(url)
            throw error
        }),
    }
    cache.delete(url)
    cache.set(url, entry)
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
    return entry.loading
}

async function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>(resolve => waiting.push(resolve))
    inFlight += 1
    try {
        return await run()
    } finally {
        inFlight -= 1
        waiting.shift()?.()
    }
}

// pdf.js takes no signal, so the wait is what gives up: the caller then closes the document.
function withinLimit<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('thumbnail timed out')), READ_LIMIT_MS)
        work.then(resolve, reject).finally(() => clearTimeout(timer))
    })
}

async function readFirstPage(url: string): Promise<ContentThumbnail | null> {
    const local = url.startsWith('blob:') ? await (await fetch(url)).blob() : null
    if (local && local.size > LOCAL_PDF_MAX_BYTES) return null
    const load = openPdfDocument(local ? { data: await local.arrayBuffer() } : { url, firstPageOnly: true })
    try {
        return await withinLimit(
            load.promise.then(async doc => {
                const page = await doc.getPage(1)
                const base = page.getViewport({ scale: 1 })
                const viewport = page.getViewport({ scale: PAGE_PIXELS / base.width })
                const canvas = document.createElement('canvas')
                canvas.width = Math.floor(viewport.width)
                canvas.height = Math.floor(viewport.height)
                await page.render({ canvas, viewport }).promise
                return { kind: 'page', src: canvas.toDataURL('image/webp', 0.85) }
            })
        )
    } catch (error) {
        if (error instanceof Error && UNREADABLE_PDF.has(error.name)) return null
        throw error
    } finally {
        void load.destroy()
    }
}

async function readTextHead(url: string, name: string): Promise<ContentThumbnail | null> {
    const { text, cut } = await withinReadLimit(signal => readFirstBytes(url, signal))
    if (!text.trim() || text.includes('\0') || scanTextForSecrets(text).length > 0) return null
    if (fileExtension(name) !== 'csv' && fileExtension(name) !== 'tsv') return { kind: 'text', text, code: isCode(name) }
    const { rows } = parseCsv(cut ? text.slice(0, text.lastIndexOf('\n') + 1) || text : text, { maxRows: TABLE_ROWS, maxColumns: TABLE_COLUMNS })
    return rows.length > 0 ? { kind: 'table', rows } : null
}

// An engine older than byte ranges answers with the whole file: the read stops by itself after the head.
async function readFirstBytes(url: string, signal: AbortSignal): Promise<{ text: string; cut: boolean }> {
    const res = await fetch(url, { signal, headers: url.startsWith('blob:') ? undefined : { Range: `bytes=0-${HEAD_BYTES - 1}` } })
    if (!res.ok) throw new Error(`thumbnail refused (${res.status})`)
    if (!res.body) return { text: '', cut: false }
    const { bytes } = await readHead(res.body, HEAD_BYTES)
    // A range answers with exactly the head, which is not `truncated`: a full head is what says the file goes on.
    // `stream` leaves out a character the cut falls in.
    return { text: new TextDecoder().decode(bytes, { stream: true }), cut: bytes.byteLength >= HEAD_BYTES }
}
