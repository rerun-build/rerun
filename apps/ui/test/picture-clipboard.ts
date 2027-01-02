import { vi } from 'vitest'

class FakeClipboardItem {
    constructor(readonly items: Record<string, Promise<Blob>>) {}
}

// A clipboard that keeps what it is given, and pictures that load and draw: happy-dom does neither.
// Undone by `vi.unstubAllGlobals()` and `vi.restoreAllMocks()`.
export function stubPictureClipboard({ readable = true }: { readable?: boolean } = {}) {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    const write = vi.fn<(items: FakeClipboardItem[]) => Promise<void>>().mockImplementation(async items => {
        await Promise.all(Object.values(items[0].items))
    })
    const drawImage = vi.fn<(image: HTMLImageElement, x: number, y: number) => void>()
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ write, writeText } as unknown as Clipboard)
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(async () => {
        if (!readable) throw new DOMException('The source image cannot be decoded.', 'EncodingError')
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as null)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(type => `data:${type};base64,${btoa('picture')}`)

    return {
        writeText,
        write,
        // The type and the address of each picture handed to the clipboard.
        pictures: async () => {
            const blobs = await Promise.all(write.mock.calls.flatMap(([items]) => Object.values(items[0].items)))
            return blobs.map((blob, index) => ({ type: blob.type, src: drawImage.mock.calls[index][0].getAttribute('src') }))
        },
    }
}
