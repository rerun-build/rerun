// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { rememberSignInService, SIGN_IN_OUTCOME_KEY, storedSignInService, type SettledSignIn, type SettledState, type SignInService } from '@/lib/oauth/sign-in-window'

vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({ name: 'Rerun' }) }))
vi.mock('./SignInGround', () => ({ SignInGround: ({ children }: { children?: React.ReactNode }) => createElement('main', null, children) }))
vi.mock('./SignInPair', () => ({ SignInPair: () => null }))

const { SignInWindow } = await import('./SignInWindow')

const CONNECTED_MS = 1600

const GMAIL: SignInService = { name: 'Gmail', icon: null }

let container: HTMLDivElement
let root: Root
const close = vi.fn()

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    close.mockReset()
    window.close = close
    window.sessionStorage.clear()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
})

const show = (props: { service?: SignInService | null; settled?: SettledState | null }) => act(async () => root.render(createElement(SignInWindow, { service: null, settled: null, ...props })))

const wait = (ms: number) =>
    act(async () => {
        vi.advanceTimersByTime(ms)
    })

function cameBack(outcome: SettledSignIn) {
    rememberSignInService(window.sessionStorage, GMAIL)
    window.sessionStorage.setItem(SIGN_IN_OUTCOME_KEY, JSON.stringify(outcome))
}

describe('SignInWindow', () => {
    it('names the app while it opens, remembers it, and never closes on its own', async () => {
        await show({ service: GMAIL })
        expect(container.textContent).toContain('Connect Rerun to Gmail')
        expect(storedSignInService()).toMatchObject(GMAIL)
        await wait(60_000)
        expect(close).not.toHaveBeenCalled()
    })

    it('shows the connected account, then closes', async () => {
        cameBack({ state: 'connected', account: 'me@acme.test' })
        await show({ settled: 'connected' })
        expect(container.textContent).toContain('Gmail connected')
        expect(container.textContent).toContain('me@acme.test')
        await wait(CONNECTED_MS - 1)
        expect(close).not.toHaveBeenCalled()
        await wait(1)
        expect(close).toHaveBeenCalledOnce()
    })

    it('leaves the window to another app connected before it closes', async () => {
        cameBack({ state: 'connected' })
        await show({ settled: 'connected' })
        await wait(CONNECTED_MS - 1)
        rememberSignInService(window.sessionStorage, { name: 'Notion', icon: null })
        await wait(60_000)
        expect(close).not.toHaveBeenCalled()
    })

    it('still closes when the browser kept nothing of the sign-in', async () => {
        await show({ settled: 'connected' })
        await wait(CONNECTED_MS)
        expect(close).toHaveBeenCalledOnce()
    })

    it('leaves a refusal on screen until it is closed', async () => {
        cameBack({ state: 'failed', reason: 'access_denied: User said no' })
        await show({ settled: 'failed' })
        expect(container.textContent).toContain('Gmail not connected')
        expect(container.textContent).toContain('access_denied: User said no')
        await wait(60_000)
        expect(close).not.toHaveBeenCalled()
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Close')!.click())
        expect(close).toHaveBeenCalledOnce()
    })

    it('still says how it went when it no longer knows the app', async () => {
        await show({ settled: 'failed' })
        expect(container.textContent).toContain('Not connected')
        await show({ settled: 'connected' })
        expect(container.textContent).toContain('Connected')
    })
})
