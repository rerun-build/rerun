// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { trackAiConnectionFailed } from '@/lib/engine/ai-connection-analytics'
import { openSignInPage } from '@/lib/desktop-shell/service-sign-in'
import { MAX_FAILED_POLLS, MAX_WAIT_MS, useDeviceCodeSignIn, type DeviceCode, type DeviceCodePoll, type DeviceCodeSignIn, type DeviceCodeSignInOptions } from './use-device-code-sign-in'

vi.mock('@/lib/engine/ai-connection-analytics', () => ({ trackAiConnectionFailed: vi.fn() }))
vi.mock('@/lib/desktop-shell/service-sign-in', () => ({ openSignInPage: vi.fn() }))

const INTERVAL_MS = 5000
const CODE: DeviceCode = { userCode: 'ABCD-1234', verificationUrl: 'https://provider.test/device', pollIntervalMs: INTERVAL_MS, expiresAt: 0 }

type Options = DeviceCodeSignInOptions<DeviceCode, string>

let root: Root
let container: HTMLDivElement
let auth: DeviceCodeSignIn<DeviceCode>
let options: Options

function Harness({ options: current, onRender }: { options: Options; onRender: (seen: DeviceCodeSignIn<DeviceCode>) => void }) {
    onRender(useDeviceCodeSignIn(current))
    return null
}

function mount(overrides: Partial<Options> = {}) {
    options = {
        provider: 'codex',
        surface: 'add_provider',
        start: vi.fn(async () => ({ ok: true as const, deviceCode: { ...CODE, expiresAt: Date.now() + 15 * 60_000 } })),
        poll: vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'pending' })),
        apply: vi.fn(async () => ({ success: true })),
        isFinalRefusal: () => false,
        ...overrides,
    }
    act(() =>
        root.render(
            createElement(Harness, {
                options,
                onRender: seen => {
                    auth = seen
                },
            }),
        ),
    )
}

async function start() {
    await act(async () => {
        void auth.start()
    })
}

async function wait(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
    container = document.createElement('div')
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.clearAllMocks()
})

describe('useDeviceCodeSignIn', () => {
    it('hands out the code, opens the provider on it, and waits', async () => {
        mount()
        await start()
        expect(auth.phase).toBe('waiting')
        expect(auth.pending?.userCode).toBe('ABCD-1234')
        expect(openSignInPage).toHaveBeenCalledWith('https://provider.test/device')
    })

    it('hands the approval to the caller, then says connected', async () => {
        mount({ poll: vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'approved', approval: 'cnx-1' })) })
        await start()
        await wait(INTERVAL_MS)
        expect(options.apply).toHaveBeenCalledWith('cnx-1')
        expect(auth.phase).toBe('connected')
    })

    it('never runs two polls at once, however slow the server', async () => {
        let answer: (poll: DeviceCodePoll<string>) => void = () => undefined
        const poll = vi.fn(() => new Promise<DeviceCodePoll<string>>(resolve => (answer = resolve)))
        mount({ poll })
        await start()
        await wait(INTERVAL_MS * 4)
        expect(poll).toHaveBeenCalledTimes(1)

        await act(async () => answer({ status: 'pending' }))
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(2)
    })

    it('stops at once on a final refusal, and says why', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'error', error: 'Declined', code: 'notInTheCatalog' }))
        mount({ poll, isFinalRefusal: refusal => refusal.code === 'notInTheCatalog' })
        await start()
        await wait(INTERVAL_MS * 3)
        expect(poll).toHaveBeenCalledTimes(1)
        expect(auth.error).toBe('Declined')
        expect(auth.phase).toBe('idle')
        expect(trackAiConnectionFailed).toHaveBeenCalledWith('codex', 'oauth', 'add_provider', 'device_auth_failed', 'Declined')
    })

    it('polls through passing refusals, and gives up after a run of them', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'error', error: 'Not authenticated' }))
        mount({ poll })
        await start()
        await wait(INTERVAL_MS * (MAX_FAILED_POLLS + 3))
        expect(poll).toHaveBeenCalledTimes(MAX_FAILED_POLLS)
        expect(auth.error).toBe('Not authenticated')
    })

    it('polls further apart once the provider asks it to slow down', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'pending' }))
        poll.mockResolvedValueOnce({ status: 'pending', slowDownMs: INTERVAL_MS })
        mount({ poll })
        await start()
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(1)
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(1)
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(2)
    })

    it('ends the wait when the code expires', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'pending' }))
        mount({ poll, start: vi.fn(async () => ({ ok: true as const, deviceCode: { ...CODE, expiresAt: Date.now() + INTERVAL_MS * 2 } })) })
        await start()
        await wait(INTERVAL_MS * 5)
        expect(poll).toHaveBeenCalledTimes(2)
        expect(auth.expired).toBe(true)
        expect(auth.phase).toBe('idle')
        expect(trackAiConnectionFailed).toHaveBeenCalledWith('codex', 'oauth', 'add_provider', 'code_expired')
    })

    it('ends the wait after the overall ceiling, even for a code that claims to live longer, and when the server is out of reach', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => {
            throw new Error('Failed to fetch')
        })
        mount({ poll, start: vi.fn(async () => ({ ok: true as const, deviceCode: { ...CODE, expiresAt: Date.now() + MAX_WAIT_MS * 10 } })) })
        await start()
        await wait(MAX_WAIT_MS + INTERVAL_MS)
        expect(auth.expired).toBe(true)
        const calls = poll.mock.calls.length
        await wait(INTERVAL_MS * 10)
        expect(poll).toHaveBeenCalledTimes(calls)
    })

    it('stops polling once unmounted', async () => {
        const poll = vi.fn(async (): Promise<DeviceCodePoll<string>> => ({ status: 'pending' }))
        mount({ poll })
        await start()
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(1)
        act(() => root.unmount())
        root = createRoot(container)
        await wait(INTERVAL_MS * 5)
        expect(poll).toHaveBeenCalledTimes(1)
    })

    it('says the start failed in the reader language when the action throws', async () => {
        mount({ start: vi.fn(async () => Promise.reject(new Error('fetch failed'))) })
        await start()
        expect(auth.error).toBe('Could not start the connection')
        expect(auth.phase).toBe('idle')
        expect(openSignInPage).not.toHaveBeenCalled()
    })
})
