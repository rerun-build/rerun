// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RefusalError } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { useCanShowTask } from './useTaughtTasks'

vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPartFor: vi.fn() }))

const read = vi.mocked(readBootPartFor)

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement

function Probe() {
    return useCanShowTask('agent') ? 'offered' : 'absent'
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
    vi.useFakeTimers()
    read.mockReset()
    host = document.createElement('div')
    root = createRoot(host)
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
})

describe('useCanShowTask', () => {
    it('asks again after a read that failed, and offers it once the machine answers', async () => {
        read.mockRejectedValueOnce(new Error('no answer after 15 s')).mockResolvedValue([])
        await act(async () => root.render(<Probe />))
        expect(host.textContent).toBe('absent')
        await wait(3_000)
        expect(host.textContent).toBe('offered')
        await wait(60_000)
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('gives up after three more tries', async () => {
        read.mockRejectedValue(new Error('no answer after 15 s'))
        await act(async () => root.render(<Probe />))
        for (let i = 0; i < 6; i++) await wait(3_000)
        expect(host.textContent).toBe('absent')
        expect(read).toHaveBeenCalledTimes(4)
    })

    it('takes a refusal as the answer', async () => {
        read.mockRejectedValue(new RefusalError({ ok: false, code: 'forbidden', error: 'no' } as never))
        await act(async () => root.render(<Probe />))
        await wait(60_000)
        expect(read).toHaveBeenCalledTimes(1)
        expect(host.textContent).toBe('absent')
    })
})
