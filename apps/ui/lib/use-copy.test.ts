// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCopy } from './use-copy'

let root: Root
let copier: ReturnType<typeof useCopy>
const writeText = vi.fn<(value: string) => Promise<void>>()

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

async function copy(value: string) {
    await act(async () => {
        copier.copy(value)
    })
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
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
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
        await copy('secret')
        expect(copier.copied).toBe(false)
    })
})
