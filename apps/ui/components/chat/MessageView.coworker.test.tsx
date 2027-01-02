// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stepGroupShowsActivity } from '@/lib/agent-chat-loader'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/hooks/useToolDisplay', () => ({ useToolDisplay: () => (name: string) => ({ label: name, iconProps: {} }) }))
vi.mock('./StepRow', async original => ({ ...(await original<typeof import('./StepRow')>()), StepGlyph: () => null }))
vi.mock('./ToolCallStep', () => ({ ToolCallStep: () => null }))
vi.mock('./MessageBubbles', () => ({ MessageBubbles: ({ children }: { children: string }) => createElement('p', null, children) }))
vi.mock('./ChatFace', () => ({ ChatFace: ({ act: played }: { act: string }) => createElement('i', { 'data-act': played }) }))

const { MessageView } = await import('./MessageView')

type Part = UIMessage['parts'][number]
const tool = (toolName: string, state: 'input-available' | 'output-available') => ({ type: 'dynamic-tool', toolName, toolCallId: `${toolName}-1`, state, input: {}, output: {} }) as unknown as Part
const text = (state: 'streaming' | 'done'): Part => ({ type: 'text', text: 'Here it is.', state })
const answer = (...parts: Part[]): UIMessage => ({ id: 'a1', role: 'assistant', parts })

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

// The acts of the coworkers in its steps, and whether the line under the thread shows it too, as AgentChat decides.
function drawn(message: UIMessage, { running, restAct }: { running: boolean; restAct?: 'waiting' | 'done' }) {
    const coworkerBelow = running && !stepGroupShowsActivity(message)
    act(() => root.render(createElement(MessageView, { message, agentId: 'agent-1', isActive: running, carriesCoworker: true, coworkerBelow, restAct })))
    return { inSteps: [...container.querySelectorAll('[data-act]')].map(face => face.getAttribute('data-act')), coworkerBelow }
}

describe('the coworker in its thread', () => {
    it('stands beside the step it is taking, doing what the step does', () => {
        expect(drawn(answer(tool('web_search', 'input-available')), { running: true })).toEqual({ inSteps: ['searching'], coworkerBelow: false })
        expect(drawn(answer(tool('web_search', 'output-available'), tool('shell_exec', 'input-available')), { running: true })).toEqual({ inSteps: ['running'], coworkerBelow: false })
    })

    it('leaves its steps for the line under the thread, never on both', () => {
        const between = answer(tool('web_search', 'output-available'))
        const writing = answer(tool('web_search', 'output-available'), text('streaming'))
        expect(drawn(between, { running: true })).toEqual({ inSteps: [], coworkerBelow: true })
        expect(drawn(writing, { running: true })).toEqual({ inSteps: [], coworkerBelow: true })
    })

    it('comes back beside its last steps once the run is over', () => {
        const done = answer(tool('fs_read', 'output-available'), text('done'), tool('web_search', 'output-available'), text('done'))
        expect(drawn(done, { running: false })).toEqual({ inSteps: ['rest'], coworkerBelow: false })
        expect(drawn(done, { running: false, restAct: 'waiting' })).toEqual({ inSteps: ['waiting'], coworkerBelow: false })
    })

    it('draws nothing of the thoughts that only led to an emoji, and keeps them beside an answer', () => {
        const thought = { type: 'reasoning', text: 'They only say thanks.', state: 'done' } as Part
        const reaction = { ...tool('react_to_message', 'output-available'), input: { emoji: '👍' } } as Part
        expect(drawn(answer(thought, reaction), { running: false }).inSteps).toEqual([])
        expect(container.textContent).toBe('')
        expect(drawn(answer(thought, reaction, text('done')), { running: false }).inSteps).toEqual(['rest'])
    })

    it('is seen finishing by whoever watched it work', () => {
        drawn(answer(tool('web_search', 'output-available'), text('streaming')), { running: true })
        expect(drawn(answer(tool('web_search', 'output-available'), text('done')), { running: false, restAct: 'done' }).inSteps).toEqual(['done'])
    })

    it('rests in a thread opened once its run is over', () => {
        expect(drawn(answer(tool('web_search', 'output-available'), text('done')), { running: false, restAct: 'done' }).inSteps).toEqual(['rest'])
    })
})
