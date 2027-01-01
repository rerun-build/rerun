import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getDocument, destroyTask } = vi.hoisted(() => {
    const destroyTask = vi.fn(async () => {})
    return { destroyTask, getDocument: vi.fn((_: Record<string, unknown>) => ({ promise: Promise.resolve({ numPages: 1 }), destroy: destroyTask })) }
})

vi.mock('pdfjs-dist', () => ({
    getDocument,
    PDFWorker: { create: () => ({}) },
    PDFDataRangeTransport: class {
        onDataRange = vi.fn()
        constructor(public length: number, public initialData: Uint8Array) {}
    },
}))

const { openPdfDocument } = await import('./pdf-document')

type Transport = { length: number; initialData: Uint8Array; onDataRange: ReturnType<typeof vi.fn>; requestDataRange: (begin: number, end: number) => void }

const fetchMock = vi.fn<typeof fetch>()
const startWorker = vi.fn()

function serves(size: number) {
    fetchMock.mockImplementation(async (_, init) => {
        const [begin, last] = new Headers(init?.headers).get('range')!.replace('bytes=', '').split('-').map(Number) as [number, number]
        const end = Math.min(last + 1, size)
        return new Response(new Uint8Array(end - begin), { status: 206, headers: { 'Content-Range': `bytes ${begin}-${end - 1}/${size}` } })
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('Worker', class {
        terminate = vi.fn()
        constructor() {
            startWorker()
        }
    })
})

afterEach(() => vi.unstubAllGlobals())

describe('the first page of a PDF on the machine', () => {
    it('reads a heavy file by ranges, and only the ones asked for', async () => {
        serves(40_000_000)
        await openPdfDocument({ url: '/raw/heavy.pdf', firstPageOnly: true }).promise
        const { range, ...options } = getDocument.mock.calls[0]![0] as { range: Transport }
        expect(options).toMatchObject({ disableAutoFetch: true, disableStream: true })
        expect(range.length).toBe(40_000_000)
        expect(range.initialData.byteLength).toBe(65_536)
        expect(fetchMock).toHaveBeenCalledTimes(1)

        range.requestDataRange(39_976_960, 40_000_000)
        await vi.waitFor(() => expect(range.onDataRange).toHaveBeenCalledWith(39_976_960, new Uint8Array(23_040)))
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('reads a small file in one request', async () => {
        serves(2_000)
        await openPdfDocument({ url: '/raw/cv.pdf', firstPageOnly: true }).promise
        expect((getDocument.mock.calls[0]![0] as { data: Uint8Array }).data.byteLength).toBe(2_000)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('takes the whole file an engine without ranges answers with', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array(200_000)))
        await openPdfDocument({ url: '/raw/old.pdf', firstPageOnly: true }).promise
        expect((getDocument.mock.calls[0]![0] as { data: Uint8Array }).data.byteLength).toBe(200_000)
    })

    it('closes the document when a range is refused', async () => {
        serves(40_000_000)
        await openPdfDocument({ url: '/raw/heavy.pdf', firstPageOnly: true }).promise
        fetchMock.mockResolvedValue(new Response(null, { status: 502 }))
        ;(getDocument.mock.calls[0]![0] as { range: Transport }).range.requestDataRange(0, 1)
        await vi.waitFor(() => expect(destroyTask).toHaveBeenCalled())
    })

    it('starts no worker once closed', async () => {
        serves(2_000)
        const load = openPdfDocument({ url: '/raw/cv.pdf', firstPageOnly: true })
        const refused = expect(load.promise).rejects.toThrow()
        await load.destroy()
        await refused
        expect(startWorker).not.toHaveBeenCalled()
    })
})

it('leaves a PDF opened in full to pdf.js', async () => {
    await openPdfDocument({ url: '/raw/cv.pdf' }).promise
    expect(getDocument.mock.calls[0]![0]).toMatchObject({ url: '/raw/cv.pdf' })
    expect(fetchMock).not.toHaveBeenCalled()
})
