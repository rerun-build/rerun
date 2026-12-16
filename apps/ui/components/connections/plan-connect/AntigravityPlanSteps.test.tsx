// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

const actions = vi.hoisted(() => ({ startAntigravitySignInAction: vi.fn(), finishAntigravitySignInAction: vi.fn(), cancelAntigravitySignInAction: vi.fn() }))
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

const LINK = 'https://accounts.google.com/o/oauth2/auth?prompt=consent+select_account'
const REFUSED = { ok: false, error: 'Google did not accept this code. Get a new link and sign in again.', code: 'antigravityCodeRefused' }

let tab: { opener: unknown; closed: boolean; location: { href: string }; close: ReturnType<typeof vi.fn> }
let container: HTMLDivElement
let root: Root
let clipboard = ''
const onSignedIn = vi.fn(async () => ({ success: true }))

const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.includes(label))

async function signIn(label = 'Sign in with Google') {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => {
        button(label)!.click()
        await vi.advanceTimersByTimeAsync(6000)
    })
    vi.useRealTimers()
}

async function paste(text: string) {
    clipboard = text
    await act(async () => {
        button('Paste')!.click()
        await new Promise(resolve => setTimeout(resolve, 0))
    })
}

function render(target: { connectionId?: string; name?: string } = { name: 'Google AI' }) {
    act(() => root.render(createElement(TooltipProvider, null, createElement(PlanConnect, { provider: 'antigravity', onKeys: vi.fn(), onSignedIn, target, surface: 'add_provider', lastStep: (linked: boolean) => ({ title: linked ? 'Linked' : 'Name it' }) }))))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    tab = { opener: window, closed: false, location: { href: '' }, close: vi.fn() }
    vi.stubGlobal('open', vi.fn(() => tab))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => clipboard } })
    actions.startAntigravitySignInAction.mockResolvedValue({ ok: true, ticket: 'ticket-1', verificationUrl: LINK, expiresAt: Date.now() + 600_000 })
    actions.finishAntigravitySignInAction.mockResolvedValue({ ok: true, connectionId: 'cnx-agy' })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

describe('connecting a Google AI plan', () => {
    it('opens Google, sends the code it shows to the machine and hands over the connection it made', async () => {
        render()
        await signIn()
        expect(window.open).toHaveBeenCalledTimes(1)
        expect(tab.location.href).toBe(LINK)
        expect(tab.opener).toBeNull()
        await paste('4/0-code')
        expect(actions.finishAntigravitySignInAction).toHaveBeenCalledWith({ ticket: 'ticket-1', code: '4/0-code', name: 'Google AI' })
        expect(onSignedIn).toHaveBeenCalledWith('cnx-agy')
        expect(container.textContent).toContain('All set!')
    })

    it('opens the tab in the click itself, before the machine has made the link, so Safari lets it through', async () => {
        let answer: (value: unknown) => void = () => {}
        actions.startAntigravitySignInAction.mockReturnValue(new Promise((resolve) => (answer = resolve)))
        render()
        act(() => button('Sign in with Google')!.click())
        expect(window.open).toHaveBeenCalledWith('', '_blank')
        expect(tab.location.href).toBe('')
        await act(async () => answer({ ok: true, ticket: 'ticket-1', verificationUrl: LINK, expiresAt: Date.now() + 600_000 }))
        expect(tab.location.href).toBe(LINK)
    })

    it('signs the same connection in again', async () => {
        render({ connectionId: 'cnx-agy' })
        await signIn()
        await paste('4/0-code')
        expect(actions.finishAntigravitySignInAction).toHaveBeenCalledWith({ ticket: 'ticket-1', code: '4/0-code', connectionId: 'cnx-agy' })
    })

    it('after a refused code, says why and offers a new link, which the next code goes to', async () => {
        actions.finishAntigravitySignInAction.mockResolvedValueOnce(REFUSED)
        render()
        await signIn()
        await paste('4/0-dead')
        expect(container.textContent).toContain('Google did not accept this code')
        expect(button('Get a new link')).toBeDefined()
        actions.startAntigravitySignInAction.mockResolvedValue({ ok: true, ticket: 'ticket-2', verificationUrl: LINK, expiresAt: Date.now() + 600_000 })
        await signIn('Get a new link')
        await paste('4/0-fresh')
        expect(actions.finishAntigravitySignInAction).toHaveBeenLastCalledWith({ ticket: 'ticket-2', code: '4/0-fresh', name: 'Google AI' })
        expect(onSignedIn).toHaveBeenCalledWith('cnx-agy')
    })

    // A code pasted with no link open had nowhere to go: the field emptied without a word.
    it('holds the code field until a link is open, and again once a code was refused', async () => {
        render()
        const field = () => container.querySelector('input')!
        expect(field().disabled).toBe(true)
        expect(button('Paste')!.disabled).toBe(true)

        await signIn()
        expect(field().disabled).toBe(false)
        expect(button('Paste')!.disabled).toBe(false)

        actions.finishAntigravitySignInAction.mockResolvedValueOnce(REFUSED)
        await paste('bad-code')
        expect(field().disabled).toBe(true)
        expect(button('Paste')!.disabled).toBe(true)
    })

    it('lets the previous link go when a new one is asked for', async () => {
        render()
        await signIn()
        await signIn('Open Google again')
        expect(actions.startAntigravitySignInAction).toHaveBeenLastCalledWith('ticket-1')
    })

    it('says so when the machine cannot start the sign-in', async () => {
        actions.startAntigravitySignInAction.mockResolvedValue({ ok: false, error: 'This machine could not start Google’s sign-in. Try again in a little while.', code: 'antigravityRuntimeUnavailable' })
        render()
        await signIn()
        expect(container.textContent).toContain("This machine could not start Google's sign-in.")
        expect(tab.close).toHaveBeenCalled()
        expect(tab.location.href).toBe('')
    })

    it('lets the machine drop the sign-in when the screen closes before the code', async () => {
        render()
        await signIn()
        act(() => root.unmount())
        root = createRoot(container)
        expect(actions.cancelAntigravitySignInAction).toHaveBeenCalledWith('ticket-1')
    })
})
