// @vitest-environment happy-dom
import tools from '@rerun/i18n/messages/en/tools.json'
import type { UIMessage } from 'ai'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createTranslator } from 'use-intl/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const tTools = createTranslator({ locale: 'en', messages: tools as never })

vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (namespace === 'tools' ? tTools : (key: string) => key), useLocale: () => 'en' }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('./ChatFace', () => ({ ChatFace: () => null }))

const { MessageView } = await import('./MessageView')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

const PLAIN = tools.labels.browser_fill
const INPUT = { steps: [{ action: 'fill', name: 'Name', value: 'Marie' }, { action: 'choose', name: 'Reason', value: 'Holiday' }] }

function opened(call: object): string {
    const message = { id: 'a1', role: 'assistant', parts: [{ type: 'dynamic-tool', toolName: 'browser_fill', toolCallId: 'fill-1', input: INPUT, ...call }] } as unknown as UIMessage
    act(() => root.render(createElement(MessageView, { message, agentId: 'agent-1', isActive: false })))
    act(() => container.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click())
    return container.textContent!
}

describe('a page a coworker filled in', () => {
    it('reads one line per field, with what it holds or why it stopped', () => {
        const output = JSON.stringify({ status: 'stopped', steps: [{ kind: 'fill', target: 'Name', value: 'Marie', status: 'done' }, { kind: 'choose', target: 'Reason', value: 'Holiday', status: 'failed', problem: 'missing' }] })
        const text = opened({ state: 'output-available', output })
        expect(text).toContain('NameMarie')
        expect(text).toContain('ReasonField not found')
        expect(text).not.toContain(PLAIN)
    })

    it('stays one plain step when the call failed', () => {
        expect(opened({ state: 'output-error', errorText: 'No screen' })).toContain(PLAIN)
    })

    it('stays one plain step when nothing in the result reads as a field', () => {
        expect(opened({ state: 'output-available', output: 'The page did not load' })).toContain(PLAIN)
    })
})
