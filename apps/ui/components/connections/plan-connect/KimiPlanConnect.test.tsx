// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

const actions = vi.hoisted(() => ({ startKimiSignInAction: vi.fn(), pollKimiSignInAction: vi.fn(), cancelKimiSignInAction: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-connection.actions', () => actions)
vi.mock('@/lib/engine/ai-connection-analytics', () => ({ trackAiConnectionFailed: vi.fn() }))
vi.mock('@rerun/ui/foreman', () => ({ Orb: () => null }))
// The track's cursor and bubbles animate; happy-dom cancels each animation with an AbortError.
vi.mock('motion/react', async () => {
    const { createElement: h, forwardRef } = await import('react')
    const MOTION_PROPS = new Set(['initial', 'animate', 'exit', 'transition', 'layout', 'layoutId'])
    const strip = (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([key]) => !MOTION_PROPS.has(key)))
    const element = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => h(tag, { ...strip(props), ref }))
    return { useReducedMotion: () => true, LayoutGroup: ({ children }: { children: unknown }) => children, AnimatePresence: ({ children }: { children: unknown }) => children, motion: new Proxy({}, { get: (_target, tag: string) => element(tag) }) }
})

const { PlanConnect } = await import('./PlanConnect')

const VERIFICATION_URL = 'https://www.kimi.com/code/authorize_device?user_code=WXYZ-1234'
const STARTED = { ok: true, ticket: 'sealed-ticket', userCode: 'WXYZ-1234', verificationUrl: VERIFICATION_URL, pollIntervalMs: 5000, expiresAt: Date.now() + 1_800_000 }

let container: HTMLDivElement
let root: Root
type Mutation = { success: boolean; error?: string }
let onSignedIn: ReturnType<typeof vi.fn<(connectionId: string) => Promise<Mutation>>>
let tab: { closed: boolean; opener: unknown; location: { href: string }; close: () => void }
const open = vi.fn()

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    tab = { closed: false, opener: window, location: { href: '' }, close: vi.fn(() => void (tab.closed = true)) }
    open.mockReturnValue(tab)
    vi.stubGlobal('open', open)
    actions.startKimiSignInAction.mockResolvedValue(STARTED)
    actions.pollKimiSignInAction.mockResolvedValue({ status: 'pending' })
    actions.cancelKimiSignInAction.mockResolvedValue(undefined)
    onSignedIn = vi.fn(async () => ({ success: true }))
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(createElement(TooltipProvider, null, createElement(PlanConnect, { provider: 'kimi', onKeys: vi.fn(), onSignedIn, target: { name: 'Kimi' }, surface: 'add_provider', lastStep: linked => ({ title: linked ? 'Linked' : 'Name it' }) }))))
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.includes(label))

async function getCode(label = 'Get code') {
    await act(async () => button(label)!.click())
}

async function tick() {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
    })
}

describe('the Kimi Code sign-in of the AI providers panel', () => {
    it("hands out Kimi's code, in a tab opened on the click and sent to Kimi once the code is there", async () => {
        expect(container.textContent).toContain('Get a code from Kimi')
        await getCode()
        expect(open).toHaveBeenCalledWith('', '_blank')
        expect(tab.location.href).toBe(VERIFICATION_URL)
        expect(tab.opener).toBeNull()
        expect(container.textContent).toContain('WXYZ-1234')
        expect(container.textContent).toContain('Waiting for Kimi')
        expect(container.querySelector(`a[href="${VERIFICATION_URL}"]`)).not.toBeNull()
    })

    it('polls with the ticket and the name, then hands over the connection the machine stored', async () => {
        await getCode()
        await tick()
        expect(actions.pollKimiSignInAction).toHaveBeenCalledWith({ ticket: 'sealed-ticket', name: 'Kimi' })
        expect(onSignedIn).not.toHaveBeenCalled()

        actions.pollKimiSignInAction.mockResolvedValue({ status: 'connected', connectionId: 'cnx-kimi' })
        await tick()
        expect(onSignedIn).toHaveBeenCalledWith('cnx-kimi')
        expect(container.textContent).toContain('Linked')
    })

    it('says the code ran out, and lets it go when a new one is asked', async () => {
        await getCode()
        actions.pollKimiSignInAction.mockResolvedValue({ status: 'error', error: 'This Kimi sign-in has expired. Get a new code and sign in again.', code: 'kimiSignInExpired' })
        await tick()
        await tick()
        expect(container.textContent).toContain('This Kimi sign-in has expired.')
        expect(actions.pollKimiSignInAction).toHaveBeenCalledTimes(1)

        await getCode('Get a new code')
        expect(actions.startKimiSignInAction).toHaveBeenLastCalledWith('sealed-ticket')
    })

    it('closes the blank tab when the machine has to update first', async () => {
        actions.startKimiSignInAction.mockResolvedValue({ ok: false, error: 'Kimi Code arrives with the next update of this machine. Try again in a little while.', code: 'kimiNeedsUpdate' })
        await getCode()
        expect(container.textContent).toContain('Kimi Code arrives with the next update of this machine.')
        expect(tab.close).toHaveBeenCalled()
    })

    it("lets the machine's sign-in go when the screen closes before Kimi approved", async () => {
        await getCode()
        act(() => root.unmount())
        root = createRoot(container)
        expect(actions.cancelKimiSignInAction).toHaveBeenCalledWith('sealed-ticket')
    })

    it('keeps the sign-in once the machine stored the connection', async () => {
        await getCode()
        actions.pollKimiSignInAction.mockResolvedValue({ status: 'connected', connectionId: 'cnx-kimi' })
        await tick()
        act(() => root.unmount())
        root = createRoot(container)
        expect(actions.cancelKimiSignInAction).not.toHaveBeenCalled()
    })
})
