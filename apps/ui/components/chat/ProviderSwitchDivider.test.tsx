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
})
