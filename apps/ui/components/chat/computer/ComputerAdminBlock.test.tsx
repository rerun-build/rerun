// @vitest-environment happy-dom
import { expiryOf, type ComputerAdmin, type RemoteAdminChange } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

// RER-2121: a command stopped on sudo, its Admin commands lent from the chat by the person who linked the
// computer.

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
const setComputerAdminAction = vi.hoisted(() => vi.fn<(computerId: string, change: RemoteAdminChange) => Promise<unknown>>())
vi.mock('@/app/api/_actions/remote-computers.actions', () => ({ allowOnComputerAction: vi.fn(), setComputerAdminAction }))

const { ComputerAccessBlock } = await import('./ComputerAccessBlock')

MotionGlobalConfig.skipAnimations = true
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OFF: ComputerAdmin = { on: false, until: null, mine: true, ready: true, pending: false, ownerName: 'Léa' }
const FAILED = /Could not load this|Engine unreachable|Could not reach the engine/
const input = { computer: '#studio', reason: 'Update Xcode', commands: ['sudo softwareupdate -i -a'] }

let container: HTMLDivElement
let root: Root
let onReply: ReturnType<typeof vi.fn<(text: string) => void>>
let admin: ComputerAdmin | null
let hub: 'answers' | 'fails' | 'refuses' | 'blocks'

// The answer of `/api/bootstrap` streams in over real ticks of the event loop, which no fake timer moves.
const streamIn = async () => {
    for (let tick = 0; tick < 30; tick++) await new Promise(resolve => setImmediate(resolve))
}
const pass = async (ms: number) => {
    for (let step = 0; step < 4; step++) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(ms / 4)
            await streamIn()
        })
    }
}
const shown = () => container.textContent ?? ''
const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.trim() === label)
const click = (label: string) => act(async () => button(label)?.click())

async function open() {
    await act(async () => root.render(createElement(ComputerAccessBlock, { input, output: { status: 'delivered', card: { computerId: 'c1', always: null, admin: true } }, coworkerName: 'Scout', onReply })))
    await pass(200)
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    vi.clearAllMocks()
    setComputerAdminAction.mockReset()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onReply = vi.fn<(text: string) => void>()
    admin = OFF
    hub = 'answers'
    answerHub((part, handle) => {
        if (part !== 'computerAdmin' || handle !== 'studio') throw new Error(`unexpected read of ${part}:${String(handle)}`)
        if (hub === 'blocks') return BLOCKED
        if (hub === 'fails') throw new Error('hub down')
        if (hub === 'refuses') return { ok: false, code: 'computerNotFound' }
        return { ok: true, computerId: 'c1', admin }
    })
})

afterEach(async () => {
    act(() => root.unmount())
    container.remove()
    // A wait cut short still reads the computer again: its batch would hold every read of the next test.
    await vi.advanceTimersByTimeAsync(20_000)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('the card of a command that needs sudo', () => {
    it('answers yes only once the computer itself said Admin commands are on', async () => {
        setComputerAdminAction.mockImplementation(async (_id, change) => ({ ok: true, admin: (admin = { ...OFF, ...change, pending: true }) }))
        await open()
        expect(shown()).toContain('Scout needs Admin commands on')
        expect(shown()).toContain('sudo softwareupdate -i -a')
        await click('Allow until tonight')
        await pass(2_000)
        expect(setComputerAdminAction).toHaveBeenCalledWith('c1', { on: true, until: expiryOf('tonight') })
        expect(onReply).not.toHaveBeenCalled()

        admin = { ...admin!, pending: false }
        await pass(4_000)
        expect(onReply).toHaveBeenCalledTimes(1)
        expect(onReply.mock.calls[0][0]).toMatch(/^Computer access: \*\*APPROVED\*\* — #studio/)
        expect(shown()).toContain('Admin commands are on. Scout picks up.')
    })

    it('stays, and answers nothing, when the computer refused or never answered', async () => {
        setComputerAdminAction.mockImplementation(async (_id, change) => ({ ok: true, admin: { ...OFF, ...change, pending: true } }))
        await open()
        await click('Allow until tonight')
        await pass(4_000)
        expect(toast.error).toHaveBeenLastCalledWith('The computer did not take it. If a coworker is using its screen, try again once it is done.')

        admin = { ...OFF, on: true, pending: true }
        await click('Allow until tonight')
        await pass(20_000)
        expect(toast.error).toHaveBeenLastCalledWith('The computer has not answered yet. Admin commands turn on once it is back online.')
        expect(onReply).not.toHaveBeenCalled()
        expect(button('Allow until tonight')?.disabled).toBe(false)
    })

    it('says a refusal of the hub, and keeps the card', async () => {
        setComputerAdminAction.mockResolvedValue({ ok: false, code: 'computerAdminOwnerOnly' })
        await open()
        await click('Allow until tonight')
        await pass(200)
        expect(toast.error).toHaveBeenCalledWith('Only the person who linked this computer can change its Admin commands.')
        expect(onReply).not.toHaveBeenCalled()
        expect(button('Allow until tonight')).toBeDefined()
    })

    it('is declined without touching the computer', async () => {
        await open()
        await click('Not now')
        expect(setComputerAdminAction).not.toHaveBeenCalled()
        expect(onReply.mock.calls[0][0]).toMatch(/^Computer access: \*\*DECLINED\*\* — #studio/)
        expect(shown()).toContain('Admin commands stay off')
    })

    it('tells another member who it waits for, with nothing to allow', async () => {
        admin = { ...OFF, mine: false }
        await open()
        expect(shown()).toContain('Waiting for Léa, who linked this computer')
        expect(button('Allow until tonight')).toBeUndefined()
        expect(button('Not now')).toBeDefined()
    })

    it('says what to do once on the computer before it can be allowed, and follows it', async () => {
        admin = { ...OFF, ready: false }
        await open()
        expect(shown()).toContain('save its password and switch on Turn on from my other devices')
        expect(button('Allow until tonight')).toBeUndefined()
        admin = OFF
        await pass(11_000)
        await pass(200)
        expect(button('Allow until tonight')).toBeDefined()
    })

    it('gives way to the card of an ordinary command once sudo is lent, or cannot be from here', async () => {
        admin = { ...OFF, on: true }
        await open()
        expect(button('Allow')).toBeDefined()
        act(() => root.unmount())
        root = createRoot(container)
        admin = null
        await open()
        expect(button('Allow')).toBeDefined()
    })
})

describe('the read of its Admin commands', () => {
    it('says it failed, and reads again on Try again', async () => {
        hub = 'fails'
        await open()
        expect(shown()).toMatch(FAILED)
        expect(container.querySelector('[data-slot="skeleton"]')).toBeNull()
        expect(button('Not now')).toBeDefined()
        hub = 'answers'
        await click('Try again')
        await pass(200)
        expect(button('Allow until tonight')).toBeDefined()
    })

    it('leaves the card to be declined when it is refused, with nothing to allow nor to try again', async () => {
        hub = 'refuses'
        await open()
        expect(shown()).toContain('sudo softwareupdate -i -a')
        for (const label of ['Allow until tonight', 'Allow', 'Try again']) expect(button(label)).toBeUndefined()
        await click('Not now')
        expect(onReply).toHaveBeenCalledTimes(1)
        expect(onReply.mock.calls[0][0]).toMatch(/^Computer access: \*\*DECLINED\*\* — #studio/)
        expect(shown()).toContain('Admin commands stay off')
    })

    it('stops waiting for a hub that never answers', async () => {
        hub = 'blocks'
        await open()
        expect(shown()).not.toMatch(FAILED)
        await pass(READ_LIMIT_MS + 1_000)
        expect(shown()).toMatch(FAILED)
    })
})
