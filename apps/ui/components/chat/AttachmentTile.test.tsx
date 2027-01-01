// @vitest-environment happy-dom
import type { FileUIPart } from 'ai'
import { MotionGlobalConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ContentThumbnail } from '@/lib/files/content-thumbnail'
import { PendingFileThumb } from './PendingFileThumb'
import { AttachmentTile } from './AttachmentTile'

const { load } = vi.hoisted(() => ({ load: vi.fn<(url: string, name: string) => Promise<ContentThumbnail | null>>() }))
vi.mock('@/lib/files/content-thumbnail', async original => ({ ...(await original<object>()), loadContentThumbnail: load }))

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root
let show: () => void = () => {}

beforeEach(() => {
    load.mockReset().mockResolvedValue(null)
    const callbacks: (() => void)[] = []
    show = () => callbacks.forEach(callback => callback())
    vi.stubGlobal(
        'IntersectionObserver',
        class {
            constructor(callback: IntersectionObserverCallback) {
                callbacks.push(() => callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver))
            }
            observe() {}
            disconnect() {}
        }
    )
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

const render = (node: ReactNode) => act(async () => root.render(node))
const scrollTo = () => act(async () => show())
const tile = (name: string, agentId: string | undefined = 'agent-1') => <AttachmentTile agentId={agentId} path={`out/${name}`} label={name} onOpen={() => {}} />
const skeleton = () => container.querySelector('[data-slot="skeleton"], .animate-pulse')

describe('AttachmentTile', () => {
    it('reads the file once its tile is on screen, with its place held meanwhile', async () => {
        load.mockResolvedValue({ kind: 'page', src: 'data:page' })
        await render(tile('cv.pdf'))
        expect(load).not.toHaveBeenCalled()
        expect(skeleton()).not.toBeNull()
        await scrollTo()
        expect(load.mock.calls[0]![0]).toContain('/api/files/raw?agentId=agent-1&path=out%2Fcv.pdf')
        expect(container.querySelector('img')?.getAttribute('src')).toBe('data:page')
        expect(skeleton()).toBeNull()
    })

    it('falls back to an icon, without a word, when there is nothing to show', async () => {
        await render(tile('locked.pdf'))
        await scrollTo()
        expect(container.querySelector('svg')).not.toBeNull()
        expect(container.textContent).toBe('locked.pdf')
    })

    it('shows the icon of a file whose reads failed, then its content once the machine answers again', async () => {
        vi.useFakeTimers()
        load.mockRejectedValueOnce(new Error('no answer after 15 s')).mockRejectedValueOnce(new Error('no answer after 15 s')).mockResolvedValueOnce({ kind: 'page', src: 'data:page' })
        await render(tile('cv.pdf'))
        await scrollTo()
        expect(container.querySelector('svg')).not.toBeNull()
        expect(skeleton()).toBeNull()
        await act(async () => vi.advanceTimersByTimeAsync(10_000))
        expect(load).toHaveBeenCalledTimes(2)
        expect(container.querySelector('svg')).not.toBeNull()
        await act(async () => vi.advanceTimersByTimeAsync(30_000))
        expect(container.querySelector('img')?.getAttribute('src')).toBe('data:page')
    })

    it('gives up after three more reads, and never reads for a tile that is gone', async () => {
        vi.useFakeTimers()
        load.mockRejectedValue(new Error('down'))
        await render(tile('cv.pdf'))
        await scrollTo()
        await act(async () => vi.advanceTimersByTimeAsync(600_000))
        expect(load).toHaveBeenCalledTimes(4)
        expect(container.querySelector('svg')).not.toBeNull()
        await render(tile('letter.pdf'))
        expect(load).toHaveBeenCalledTimes(5)
        await render(null)
        await act(async () => vi.advanceTimersByTimeAsync(600_000))
        expect(load).toHaveBeenCalledTimes(5)
    })

    it('draws a table for a CSV and clean lines for Markdown', async () => {
        load.mockResolvedValueOnce({ kind: 'table', rows: [['Order', 'Country'], ['1042', 'FR']] })
        await render(tile('orders.csv'))
        await scrollTo()
        expect(container.textContent).toContain('OrderCountry1042FR')
        load.mockResolvedValueOnce({ kind: 'text', text: '# Launch\nA **big** day', code: false })
        await render(tile('notes.md'))
        await scrollTo()
        expect(container.textContent).toContain('LaunchA big day')
    })

    it('never reads an archive, an office file, a secret, nor a file it cannot reach', async () => {
        for (const name of ['photos.zip', 'contract.docx', '.env']) {
            await render(tile(name))
            await scrollTo()
        }
        await render(<AttachmentTile path="out/cv.pdf" onOpen={() => {}} />)
        await scrollTo()
        expect(load).not.toHaveBeenCalled()
        expect(container.querySelector('button')?.disabled).toBe(true)
    })

    it('names a picture or a video it cannot reach, and lets the ones it shows speak for themselves', async () => {
        for (const name of ['cover.jpg', 'clip.mp4']) {
            await render(<AttachmentTile path={`out/${name}`} onOpen={() => {}} />)
            expect(container.textContent).toBe(name)
            expect(container.querySelector('button')?.disabled).toBe(true)
            await render(tile(name))
            expect(container.textContent).toBe('')
        }
    })

    it('writes the name as it is, and keeps only a real extension from being cut', async () => {
        const kept = () => container.querySelector('.truncate + .shrink-0')?.textContent
        await render(tile('Rapport.PDF'))
        expect(container.textContent).toBe('Rapport.PDF')
        expect(kept()).toBe('.PDF')
        await render(tile('Meeting 12.03 with the client'))
        expect(container.querySelector('.truncate')?.textContent).toBe('Meeting 12.03 with the client')
        expect(kept()).toBeUndefined()
    })
})

describe('PendingFileThumb', () => {
    const file = (filename: string, mediaType: string, url = `blob:${filename}`): FileUIPart => ({ type: 'file', filename, mediaType, url })

    it('shows a picture, the first frame of a video and the content of a document before they are sent', async () => {
        await render(<PendingFileThumb file={file('a.png', 'image/png')} />)
        expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:a.png')
        await render(<PendingFileThumb file={file('a.mp4', 'video/mp4')} />)
        expect(container.querySelector('video')?.getAttribute('src')).toBe('blob:a.mp4#t=0.1')
        load.mockResolvedValue({ kind: 'page', src: 'data:page' })
        await render(<PendingFileThumb file={file('a.pdf', 'application/pdf')} />)
        await scrollTo()
        expect(container.querySelector('img')?.getAttribute('src')).toBe('data:page')
    })

    it('keeps the icon of a file without an address', async () => {
        await render(<PendingFileThumb file={file('a.pdf', 'application/pdf', '')} />)
        await scrollTo()
        expect(load).not.toHaveBeenCalled()
        expect(container.querySelector('svg')).not.toBeNull()
    })
})
