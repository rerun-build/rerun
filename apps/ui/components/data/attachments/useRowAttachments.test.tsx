// @vitest-environment happy-dom
import type { RowFile } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RowFilesSource } from '@/lib/data/source'
import type { RowAttachmentsProps } from './row-attachments'

const mocks = vi.hoisted(() => ({
    toastError: vi.fn(),
    uploads: {
        options: null as null | { onFileDone?: (item: { id: string; path: string; size: number }) => void },
        enqueue: vi.fn(),
        cancel: vi.fn(),
        byId: new Map<string, { id: string; status: string; progress: number; size: number }>(),
    },
}))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('@/hooks/useFileUploads', () => ({
    useFileUploads: (options: typeof mocks.uploads.options) => {
        mocks.uploads.options = options
        return { items: [], byId: mocks.uploads.byId, enqueue: mocks.uploads.enqueue, cancel: mocks.uploads.cancel }
    },
}))

const { toAttachment, useRowAttachments } = await import('./useRowAttachments')

const stored = (overrides: Partial<RowFile> = {}): RowFile => ({
    id: 'f1',
    table: 'reels',
    rowKey: '1',
    label: 'Cover photo',
    status: 'requested',
    file: null,
    requestedBy: 'Sarah',
    uploadedBy: null,
    uploadedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
})

function rowFiles(files: RowFile[]): RowFilesSource {
    return {
        list: vi.fn().mockResolvedValue({ success: true, files }),
        request: vi.fn(),
        attach: vi.fn().mockResolvedValue({ success: true, file: stored({ status: 'received', file: { path: 'row-files/reels/1/abc123-cover.png', name: 'cover.png', size: 3, mime: 'image/png' } }) }),
        setStatus: vi.fn().mockResolvedValue({ success: false, error: 'A piece needs its file before it is received or verified.' }),
        remove: vi.fn(),
        uploadTarget: { kind: 'agent', agentId: 'a1' },
        rawUrl: path => `/raw/${path}`,
    }
}

let container: HTMLDivElement
let root: Root
let latest: RowAttachmentsProps | null = null
const record = (value: RowAttachmentsProps | null) => {
    latest = value
}

function Probe({ source }: { source: RowFilesSource }) {
    record(useRowAttachments(source, 'reels', '1'))
    return null
}

async function mount(source: RowFilesSource) {
    await act(async () => root.render(createElement(Probe, { source })))
    await act(async () => new Promise(resolve => setTimeout(resolve, 10)))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    root = createRoot(container)
    mocks.toastError.mockReset()
    mocks.uploads.enqueue.mockReset().mockReturnValue(['job1'])
    mocks.uploads.cancel.mockReset()
    mocks.uploads.byId.clear()
})

afterEach(() => act(() => root.unmount()))

describe('toAttachment', () => {
    it('reads a stored file as a piece the block can draw', () => {
        const file = stored({ status: 'verified', file: { path: 'row-files/reels/1/x-cover.png', name: 'cover.png', size: 3, mime: 'image/png' }, uploadedBy: { id: 'u1', name: 'Léa' } })
        expect(toAttachment(file, path => `/raw/${path}`)).toMatchObject({
            id: 'f1',
            status: 'verified',
            file: { name: 'cover.png', kind: 'image', url: '/raw/row-files/reels/1/x-cover.png', thumbnailUrl: '/raw/row-files/reels/1/x-cover.png', uploadedBy: 'Léa' },
        })
        expect(toAttachment(stored(), () => '')).toEqual({ id: 'f1', label: 'Cover photo', status: 'requested' })
    })
})

describe('useRowAttachments', () => {
    it('sends the file to the folder of the row, then fills the piece it was meant for', async () => {
        const source = rowFiles([stored()])
        await mount(source)
        expect(latest?.attachments.map(a => a.label)).toEqual(['Cover photo'])

        const cover = new File(['abc'], 'cover.png', { type: 'image/png' })
        act(() => latest!.onUpload([cover], 'f1'))
        expect(mocks.uploads.enqueue).toHaveBeenCalledWith([{ file: cover, subDir: '' }], 'row-files/reels/1')

        await act(async () => mocks.uploads.options!.onFileDone!({ id: 'job1', path: 'row-files/reels/1/abc123-cover.png', size: 3 }))
        expect(source.attach).toHaveBeenCalledWith('reels', '1', { path: 'row-files/reels/1/abc123-cover.png', name: 'cover.png', size: 3, mime: 'image/png' }, 'f1')
        expect(latest?.attachments[0]).toMatchObject({ status: 'received', file: { name: 'cover.png' } })
    })

    it('refuses a dropped file that is not a recording, a photo or a PDF', async () => {
        await mount(rowFiles([]))
        act(() => latest!.onUpload([new File(['x'], 'notes.zip', { type: 'application/zip' })]))
        expect(mocks.uploads.enqueue).not.toHaveBeenCalled()
        expect(mocks.toastError).toHaveBeenCalled()
    })

    it('puts the status back when the machine refuses it', async () => {
        await mount(rowFiles([stored()]))
        await act(async () => latest!.onStatusChange('f1', 'verified'))
        expect(latest?.attachments[0]?.status).toBe('requested')
        expect(mocks.toastError).toHaveBeenCalledWith('A piece needs its file before it is received or verified.')
    })

    it('shows it is reading the pieces of the row until they come', async () => {
        let answer: (value: { success: true; files: RowFile[] }) => void = () => {}
        const source = rowFiles([])
        source.list = vi.fn(() => new Promise<{ success: true; files: RowFile[] }>(resolve => (answer = resolve)))
        await mount(source)
        expect(latest?.loading).toBe(true)
        await act(async () => answer({ success: true, files: [stored()] }))
        expect(latest?.loading).toBe(false)
        expect(latest?.attachments.map(a => a.label)).toEqual(['Cover photo'])
    })

    it('leaves the block out, quietly, on an engine that predates the files of a row', async () => {
        const source = rowFiles([])
        source.list = vi.fn().mockResolvedValue({ success: false, error: 'needs an update', code: 'dataNeedsEngineUpdate' })
        await mount(source)
        expect(latest).toBeNull()
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it('stops the upload of a requested piece instead of removing the piece', async () => {
        const source = rowFiles([stored()])
        await mount(source)
        act(() => latest!.onUpload([new File(['abc'], 'cover.png', { type: 'image/png' })], 'f1'))
        mocks.uploads.byId.set('job1', { id: 'job1', status: 'uploading', progress: 0.4, size: 3 })
        act(() => latest!.onRemove('f1'))
        expect(mocks.uploads.cancel).toHaveBeenCalledWith('job1')
        expect(source.remove).not.toHaveBeenCalled()
    })
})
