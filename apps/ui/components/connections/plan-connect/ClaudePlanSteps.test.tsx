// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

const actions = vi.hoisted(() => ({ startClaudeOAuthAction: vi.fn(), exchangeClaudeSubscriptionAction: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-connection.actions', () => actions)
vi.mock('@/lib/engine/ai-connection-analytics', () => ({ trackAiConnectionFailed: vi.fn() }))
vi.mock('@rerun/ui/foreman', () => ({ Orb: () => null }))
// The track's cursor and bubbles animate; happy-dom cancels each animation with an AbortError.
vi.mock('motion/react', async () => {
    const { createElement: h, forwardRef } = await import('react')
    const strip = ({ initial: _initial, animate: _animate, exit: _exit, transition: _transition, layout: _layout, layoutId: _layoutId, ...rest }: Record<string, unknown>) => rest
    const element = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => h(tag, { ...strip(props), ref }))
    return { useReducedMotion: () => true, LayoutGroup: ({ children }: { children: unknown }) => children, AnimatePresence: ({ children }: { children: unknown }) => children, motion: new Proxy({}, { get: (_target, tag: string) => element(tag) }) }
})

const { PlanConnect } = await import('./PlanConnect')

const REFUSED = { success: false, error: 'Claude refused this code: it expired or was already used. Click Open Claude again and paste the new code.', code: 'claudeCodeRefused' }

let container: HTMLDivElement
let root: Root
let clipboard = ''
const onKeys = vi.fn(async () => ({ success: true }))

const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.includes(label))
const field = () => container.querySelector('input[type="password"]') as HTMLInputElement
const exchanges = () => actions.exchangeClaudeSubscriptionAction.mock.calls.map(call => call[0])

async function openClaude() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => {
        button('Open Claude')!.click()
        await vi.advanceTimersByTimeAsync(6000)
    })
    vi.useRealTimers()
}

async function type(text: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
        field().dispatchEvent(new Event('input', { bubbles: true }))
    })
}

async function blur() {
    await act(async () => {
        field().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
        await new Promise(resolve => setTimeout(resolve, 0))
    })
}

async function paste(text: string) {
    clipboard = text
    await act(async () => {
        button('Paste')!.click()
        await new Promise(resolve => setTimeout(resolve, 0))
    })
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('open', vi.fn())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => clipboard } })
    actions.startClaudeOAuthAction.mockResolvedValue({ authorizeUrl: 'https://claude.ai/oauth/authorize?x', verifier: 'verifier', state: 'state' })
    actions.exchangeClaudeSubscriptionAction.mockResolvedValue(REFUSED)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(createElement(TooltipProvider, null, createElement(PlanConnect, { provider: 'claude', onKeys, onSignedIn: vi.fn(), target: { name: 'Claude' }, surface: 'add_provider', lastStep: (linked: boolean) => ({ title: linked ? 'Linked' : 'Name it' }) }))))
    await openClaude()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

describe('a code Claude refused (RER-683)', () => {
    it('is sent to Claude once, whatever blurs the field after', async () => {
        await type('dead-code#state')
        await blur()
        await blur()
        await blur()
        expect(exchanges()).toEqual(['dead-code#state'])
        expect(field().value).toBe('')
    })

    it('says what to do in plain words, never what Claude answered', async () => {
        await paste('dead-code#state')
        expect(container.textContent).toContain('Claude refused this code: it expired or was already used.')
        expect(container.textContent).not.toContain('invalid_grant')
        expect(container.textContent).not.toContain('{')
    })

    it('is not sent again when pasted again, and the reason stays on screen', async () => {
        await paste('dead-code#state')
        await paste('dead-code#state')
        expect(exchanges()).toEqual(['dead-code#state'])
        expect(container.textContent).toContain('Claude refused this code')
    })

    it('leaves the way open to the code of a new Open Claude', async () => {
        await paste('dead-code#state')
        await openClaude()
        actions.exchangeClaudeSubscriptionAction.mockResolvedValue({ success: true, keys: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-access', CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'refresh' } })
        await paste('fresh-code#state')
        expect(exchanges()).toEqual(['dead-code#state', 'fresh-code#state'])
        expect(onKeys).toHaveBeenCalledWith({ CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-access', CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'refresh' })
    })

    it('stays refused once refused, whichever came after and whatever Open Claude armed since', async () => {
        await paste('code-a#state')
        await paste('code-b#state')
        await paste('code-a#state')
        await openClaude()
        await paste('code-a#state')
        expect(exchanges()).toEqual(['code-a#state', 'code-b#state'])
        expect(container.textContent).toContain('Claude refused this code')
    })

    it('can be tried again after a refusal that was not about the code', async () => {
        actions.exchangeClaudeSubscriptionAction.mockResolvedValue({ success: false, error: 'Token exchange failed (503)' })
        await paste('code#state')
        await paste('code#state')
        expect(exchanges()).toEqual(['code#state', 'code#state'])
    })
})
