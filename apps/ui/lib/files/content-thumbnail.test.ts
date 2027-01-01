// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const openPdfDocument = vi.fn()
vi.mock('@/lib/files/pdf-document', () => ({ openPdfDocument }))

let reader: typeof import('./content-thumbnail')
const fetchMock = vi.fn<typeof fetch>()

beforeEach(async () => {
    vi.resetModules()
    openPdfDocument.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    reader = await import('./content-thumbnail')
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const answers = (body: string, status = 206) => fetchMock.mockImplementation(async () => new Response(body, { status }))

const pdf = (promise: Promise<unknown>) => ({ promise, destroy: vi.fn(async () => {}) })

function onePage() {
    const page = { getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve() }) }
    return pdf(Promise.resolve({ getPage: async () => page }))
}

function pdfError(name: string) {
    return Object.assign(new Error(name), { name })
}

describe('hasContentThumbnail', () => {
    it('reads PDFs and text, never an office file, an archive or a secret', () => {
        for (const name of ['cv.pdf', 'notes.md', 'orders.csv', 'sync.ts']) expect(reader.hasContentThumbnail(name)).toBe(true)
        for (const name of ['contract.docx', 'photos.zip', '.env', 'server.key']) expect(reader.hasContentThumbnail(name)).toBe(false)
    })
})

describe('the head of a text file', () => {
    it('asks for the first bytes only and keeps no more when the whole file comes back', async () => {
        answers('x'.repeat(50_000), 200)
        const thumbnail = await reader.loadContentThumbnail('/raw/notes.md', 'notes.md')
        expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get('range')).toBe('bytes=0-2047')
        expect(thumbnail).toEqual({ kind: 'text', text: 'x'.repeat(2048), code: false })
    })

    it('marks code as code', async () => {
        answers('const a = 1')
        expect(await reader.loadContentThumbnail('/raw/sync.ts', 'sync.ts')).toEqual({ kind: 'text', text: 'const a = 1', code: true })
    })

    it('draws a CSV as its first rows and columns', async () => {
        answers('a;b;c;d\n1;2;3;4\n')
        expect(await reader.loadContentThumbnail('/raw/orders.csv', 'orders.csv')).toEqual({ kind: 'table', rows: [['a', 'b', 'c'], ['1', '2', '3']] })
    })

    it('leaves out the row the cut falls in', async () => {
        const row = `${'v'.repeat(600)},2\n`
        answers(`h,i\n${row.repeat(4)}`)
        const thumbnail = await reader.loadContentThumbnail('/raw/wide.csv', 'wide.csv')
        expect(thumbnail?.kind === 'table' && thumbnail.rows).toHaveLength(4)
    })

    it('leaves out the character the cut falls in', async () => {
        answers(`${'x'.repeat(2047)}é and more`, 200)
        expect(await reader.loadContentThumbnail('/raw/accents.md', 'accents.md')).toEqual({ kind: 'text', text: 'x'.repeat(2047), code: false })
    })

    it('leaves out the last row of a range that is exactly the head', async () => {
        answers(`h,i\n${'v'.repeat(2000)},2\n${'w'.repeat(41)}`)
        const thumbnail = await reader.loadContentThumbnail('/raw/exact.csv', 'exact.csv')
        expect(thumbnail?.kind === 'table' && thumbnail.rows).toHaveLength(2)
    })

    it('never draws a key found in an ordinary text or table', async () => {
        answers('My server\n-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk')
        expect(await reader.loadContentThumbnail('/raw/notes.txt', 'notes.txt')).toBeNull()
        answers(`service,key\naws,AKIA${'A'.repeat(16)}\n`)
        expect(await reader.loadContentThumbnail('/raw/access.csv', 'access.csv')).toBeNull()
    })

    it('has nothing to show for an empty or a binary file, and does not ask twice', async () => {
        answers('', 200)
        expect(await reader.loadContentThumbnail('/raw/empty.txt', 'empty.txt')).toBeNull()
        expect(await reader.loadContentThumbnail('/raw/empty.txt', 'empty.txt')).toBeNull()
        expect(fetchMock).toHaveBeenCalledTimes(1)
        answers('PK\0\0')
        expect(await reader.loadContentThumbnail('/raw/data.xyz', 'data.xyz')).toBeNull()
    })
})

describe('what is kept', () => {
    it('reads again after a refusal of the hub', async () => {
        answers('down', 502)
        await expect(reader.loadContentThumbnail('/raw/notes.md', 'notes.md')).rejects.toThrow('502')
        answers('back')
        expect(await reader.loadContentThumbnail('/raw/notes.md', 'notes.md')).toEqual({ kind: 'text', text: 'back', code: false })
    })

    it('reads a file rewritten at the same path again after a minute', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        answers('first')
        await reader.loadContentThumbnail('/raw/report.md', 'report.md')
        answers('second')
        expect(await reader.loadContentThumbnail('/raw/report.md', 'report.md')).toMatchObject({ text: 'first' })
        vi.setSystemTime(Date.now() + 61_000)
        expect(await reader.loadContentThumbnail('/raw/report.md', 'report.md')).toMatchObject({ text: 'second' })
    })

    it('reads three files at a time', async () => {
        const release: (() => void)[] = []
        fetchMock.mockImplementation(() => new Promise(resolve => release.push(() => resolve(new Response('ok', { status: 206 })))))
        const all = Array.from({ length: 5 }, (_, i) => reader.loadContentThumbnail(`/raw/${i}.md`, `${i}.md`))
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
        release[0]!()
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
        release.slice(1).forEach(go => go())
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
        release.at(-1)!()
        await Promise.all(all)
    })
})

describe('the first page of a PDF', () => {
    beforeEach(() => {
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/webp;base64,AA')
    })

    it('draws it, then closes the document', async () => {
        const load = onePage()
        openPdfDocument.mockReturnValue(load)
        expect(await reader.loadContentThumbnail('/raw/cv.pdf', 'cv.pdf')).toEqual({ kind: 'page', src: 'data:image/webp;base64,AA' })
        expect(openPdfDocument).toHaveBeenCalledWith({ url: '/raw/cv.pdf', firstPageOnly: true })
        expect(load.destroy).toHaveBeenCalled()
    })

    it.each(['PasswordException', 'InvalidPDFException'])('keeps the icon of a file refused with %s', async name => {
        openPdfDocument.mockImplementation(() => pdf(Promise.reject(pdfError(name))))
        expect(await reader.loadContentThumbnail('/raw/locked.pdf', 'locked.pdf')).toBeNull()
        expect(await reader.loadContentThumbnail('/raw/locked.pdf', 'locked.pdf')).toBeNull()
        expect(openPdfDocument).toHaveBeenCalledTimes(1)
    })

    it('gives up after 15 seconds, closes the document and may try again', async () => {
        vi.useFakeTimers()
        const load = pdf(new Promise(() => {}))
        openPdfDocument.mockReturnValueOnce(load).mockReturnValueOnce(onePage())
        const slow = expect(reader.loadContentThumbnail('/raw/heavy.pdf', 'heavy.pdf')).rejects.toThrow('timed out')
        await vi.advanceTimersByTimeAsync(15_000)
        await slow
        expect(load.destroy).toHaveBeenCalled()
        expect(await reader.loadContentThumbnail('/raw/heavy.pdf', 'heavy.pdf')).toMatchObject({ kind: 'page' })
    })

    it('never opens a local file past 25 MB', async () => {
        fetchMock.mockResolvedValue({ blob: async () => ({ size: 25_000_001 }) } as Response)
        expect(await reader.loadContentThumbnail('blob:heavy', 'heavy.pdf')).toBeNull()
        expect(openPdfDocument).not.toHaveBeenCalled()
    })
})
