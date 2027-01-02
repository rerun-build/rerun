// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubPictureClipboard } from '@/test/picture-clipboard'

import { useCopy } from './use-copy'

let root: Root
let copier: ReturnType<typeof useCopy>
const writeText = vi.fn<(value: string) => Promise<void>>()
const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>()

class FakeClipboardItem {
    constructor(readonly items: Record<string, Promise<Blob>>) {}
}

function Harness({ confirmationMs, onRender }: { confirmationMs?: number; onRender: (seen: ReturnType<typeof useCopy>) => void }) {
    onRender(useCopy(confirmationMs))
    return null
}

function mount(confirmationMs?: number) {
    act(() =>
        root.render(
            createElement(Harness, {
                confirmationMs,
                onRender: seen => {
                    copier = seen
                },
            }),
        ),
    )
}

async function copy(value: string | Promise<string>) {
    let went = false
    await act(async () => {
        went = await copier.copy(value)
    })
    return went
}

async function wait(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    writeText.mockReset().mockResolvedValue(undefined)
    write.mockReset().mockImplementation(async items => {
        await (items[0] as unknown as FakeClipboardItem).items['text/plain']
    })
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText, write } as unknown as Clipboard)
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('useCopy', () => {
    it('copies the value and says so for 1.2 s by default', async () => {
        mount()
        await copy('https://example.com')
        expect(writeText).toHaveBeenCalledWith('https://example.com')
        expect(copier.copied).toBe(true)
        await wait(1199)
        expect(copier.copied).toBe(true)
        await wait(1)
        expect(copier.copied).toBe(false)
    })

    it('keeps the confirmation for as long as the caller asks', async () => {
        mount(2000)
        await copy('ABCD-1234')
        await wait(1500)
        expect(copier.copied).toBe(true)
        await wait(500)
        expect(copier.copied).toBe(false)
    })

    it('says nothing when the clipboard refuses', async () => {
        writeText.mockRejectedValue(new Error('denied'))
        mount()
        expect(await copy('secret')).toBe(false)
        expect(copier.copied).toBe(false)
    })

    it('hands a text still on its way to the clipboard at once, in the click', async () => {
        mount()
        let publish: (link: string) => void = () => {}
        const link = new Promise<string>(resolve => {
            publish = resolve
        })
        const going = copier.copy(link)
        expect(write).toHaveBeenCalledTimes(1)
        const item = write.mock.calls[0][0][0] as unknown as FakeClipboardItem
        publish('https://example.com/c/abc')
        await act(async () => {
            expect(await going).toBe(true)
        })
        expect(await (await item.items['text/plain']).text()).toBe('https://example.com/c/abc')
        expect(copier.copied).toBe(true)
    })

    it('says the copy failed when the text never comes', async () => {
        mount()
        expect(await copy(Promise.reject(new Error('not published')))).toBe(false)
        expect(copier.copied).toBe(false)
    })

    it('waits for the text where the browser has no ClipboardItem', async () => {
        vi.stubGlobal('ClipboardItem', undefined)
        mount()
        expect(await copy(Promise.resolve('https://example.com/c/abc'))).toBe(true)
        expect(writeText).toHaveBeenCalledWith('https://example.com/c/abc')
    })

    it('hands a picture to the clipboard as a PNG at once, in the click', async () => {
        const clipboard = stubPictureClipboard()
        mount()
        const going = copier.copyImage('/raw/pump.jpg')
        expect(clipboard.write).toHaveBeenCalledTimes(1)
        await act(async () => {
            expect(await going).toBe(true)
        })
        expect(await clipboard.pictures()).toEqual([{ type: 'image/png', src: '/raw/pump.jpg' }])
        expect(copier.copied).toBe(true)
        await wait(1200)
        expect(copier.copied).toBe(false)
    })

    it.each([
        ['cannot be read', () => void stubPictureClipboard({ readable: false })],
        ['is refused', () => void stubPictureClipboard().write.mockRejectedValue(new Error('denied'))],
        ['meets a browser without a clipboard for pictures', () => (stubPictureClipboard(), void vi.stubGlobal('ClipboardItem', undefined))],
    ])('says the copy failed when a picture %s', async (_case, stub) => {
        stub()
        mount()
        await act(async () => {
            expect(await copier.copyImage('/raw/pump.jpg')).toBe(false)
        })
        expect(copier.copied).toBe(false)
    })
})
