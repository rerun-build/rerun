// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

vi.mock('@rerun/ui/inbox', () => ({ CoworkerFace: ({ agentId }: { agentId: string }) => createElement('i', { 'data-face': agentId }) }))

const { StartedByDivider } = await import('./StartedByDivider')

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

describe('StartedByDivider', () => {
    it('names the coworker beside its face, between two waves', () => {
        act(() => root.render(createElement(StartedByDivider, { agentId: 'agent-2', name: 'Rerun Partnership' })))
        const line = container.firstElementChild
        expect(line?.textContent).toBe('This session was started by Rerun Partnership')
        expect(container.querySelector('[data-face="agent-2"]')).not.toBeNull()
        expect(line?.firstElementChild?.querySelector('pattern')).not.toBeNull()
        expect(line?.lastElementChild?.querySelector('pattern')).not.toBeNull()
    })
})
