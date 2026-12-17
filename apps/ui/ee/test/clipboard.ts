import { vi } from 'vitest'

type Written = { items: Record<string, Promise<Blob>> }

// happy-dom has no ClipboardItem. Returns the text of every write, in order; `vi.unstubAllGlobals()` after.
export function stubClipboard(): string[] {
    const copied: string[] = []
    vi.stubGlobal(
        'ClipboardItem',
        class {
            constructor(readonly items: Record<string, Promise<Blob>>) {}
        },
    )
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        // A browser rejects the write with its own error when the promise inside the item fails.
        value: {
            write: vi.fn(async ([item]: Written[]) => {
                const blob = await item.items['text/plain'].catch(() => {
                    throw new DOMException('Write permission denied.', 'NotAllowedError')
                })
                copied.push(await blob.text())
            }),
        },
    })
    return copied
}
