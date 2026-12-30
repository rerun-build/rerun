// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { randomUuid } from '@/lib/random-uuid'
import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('@/app/api/_actions/apps.actions', () => ({}))
vi.mock('@/hooks/useErrorText', () => ({ RefusalError: class extends Error {}, useErrorText: () => ({ code }: { code?: string }) => code ?? 'Something went wrong' }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { useWhatsappRouting } = await import('./useWhatsappRouting')

const number = randomUuid()
const routing = { senders: [], unlisted: null, access: {} }
const setError = vi.fn()
const hook: { current: ReturnType<typeof useWhatsappRouting> | null } = { current: null }
let root: Root

function Probe() {
    const routing = useWhatsappRouting({ setPending: () => {}, setError })
    useEffect(() => {
        hook.current = routing
    })
    return null
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root = createRoot(document.createElement('div'))
    act(() => root.render(createElement(Probe)))
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const pass = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
        for (let tick = 0; tick < 10; tick++) await new Promise(resolve => setImmediate(resolve))
    })

it.each([
    ['fails', () => { throw new Error('engine down') }],
    ['is never answered', () => BLOCKED],
])('says a read of the number that %s, and shows it once opened again', async (_case, answer) => {
    answerHub(answer)
    await act(async () => void hook.current!.open(number))
    await pass(READ_LIMIT_MS + 1_000)
    expect(setError).toHaveBeenLastCalledWith('Something went wrong')
    expect(hook.current!.view).toBeNull()

    answerHub(name => ({ ok: true, value: name === 'whatsappRouting' ? routing : [] }))
    await act(async () => void hook.current!.open(number))
    await pass(1_000)
    expect(hook.current!.view).toEqual(routing)
    expect(hook.current!.chats).toEqual([])
})
