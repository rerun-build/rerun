// @vitest-environment happy-dom
import type { ProviderSwitch } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: () => ({ connections: [] }) }))

const { ProviderSwitchDivider } = await import('./ProviderSwitchDivider')

const signedOut: ProviderSwitch = {
    kind: 'switch',
    from: { connectionId: 'claude-a', provider: 'claude', model: 'claude-opus-4-8', name: 'Claude' },
    to: { connectionId: 'claude-b', provider: 'claude', model: 'claude-opus-4-8', name: 'Work Claude' },
    resetsAt: null,
    reason: 'signedOut',
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

// RER-1500: a run moved off an account its provider signed out says so, not that a limit was reached.
describe('ProviderSwitchDivider', () => {
    it('says the account was signed out, then that it is back once reconnected', () => {
        act(() => root.render(createElement(ProviderSwitchDivider, { change: signedOut })))
        expect(container.textContent).toContain('signed out')
        expect(container.textContent).not.toContain('limit')

        act(() => root.render(createElement(ProviderSwitchDivider, { change: { ...signedOut, kind: 'back', from: signedOut.to, to: signedOut.from } })))
        expect(container.textContent).toContain('reconnected')
        expect(container.textContent).not.toContain('reset')
    })

    it('says the account was suspended, never signed out', () => {
        act(() => root.render(createElement(ProviderSwitchDivider, { change: { ...signedOut, suspended: true } })))
        expect(container.textContent).toContain('suspended')
        expect(container.textContent).not.toContain('signed out')
    })

    it('says the plan is no longer active when that is why the account was turned away', () => {
        act(() => root.render(createElement(ProviderSwitchDivider, { change: { ...signedOut, planEnded: true } })))
        expect(container.textContent).toContain('no active plan')
        expect(container.textContent).not.toContain('signed out')
    })

    // RER-1938: the line reads like every other moment of the thread, between two waves.
    it.each<[string, ProviderSwitch]>([
        ['a limit', { ...signedOut, reason: 'limit', resetsAt: '2099-12-01T09:00:00Z' }],
        ['a failure', { ...signedOut, reason: 'error' }],
        ['a signed out account', signedOut],
        ['the way back', { ...signedOut, kind: 'back', reason: 'limit' }],
    ])('draws %s between two waves, never straight lines', (_, change) => {
        act(() => root.render(createElement(ProviderSwitchDivider, { change })))
        const line = container.firstElementChild
        expect(line?.firstElementChild?.querySelector('pattern')).not.toBeNull()
        expect(line?.lastElementChild?.querySelector('pattern')).not.toBeNull()
        expect(container.querySelector('.h-px')).toBeNull()
    })
})
