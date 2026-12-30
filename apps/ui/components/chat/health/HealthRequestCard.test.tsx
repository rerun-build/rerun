// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HITL_CANCELLED } from '@/lib/chat-hitl'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))

const { HealthRequestCard } = await import('./HealthRequestCard')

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

describe('HealthRequestCard', () => {
    it('says who asks and why, and resumes the coworker once on Not now', () => {
        const onReply = vi.fn<(text: string) => void>()
        act(() => root.render(createElement(HealthRequestCard, { input: { reason: 'To plan your week.' }, coworkerName: 'Maya', onReply })))
        expect(container.textContent).toContain('Maya needs your health data')
        expect(container.textContent).toContain('To plan your week.')
        const buttons = container.querySelectorAll('button')
        expect(buttons).toHaveLength(1)
        act(() => buttons[0]!.click())
        act(() => buttons[0]!.click())
        expect(onReply.mock.calls).toEqual([[HITL_CANCELLED.health]])
    })
})
