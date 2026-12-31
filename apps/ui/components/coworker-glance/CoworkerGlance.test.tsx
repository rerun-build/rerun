// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InboxItem } from '@/hooks/useInboxItems'
import type { InboxPeek, PeekAnswerOutcome } from '@/hooks/useInboxPeek'
import type { GlanceActivity } from './CoworkerGlance'

// The member a card is addressed to reads the session: these cards answer anyone in the chat.
vi.mock('@/hooks/useApprovalApprover', () => ({ useApprovalApprover: () => undefined, useApproverComposerGate: (_pending: unknown, _agentId: unknown, otherwise: unknown) => ({ gate: otherwise, held: false }) }))
vi.mock('motion/react', async () => (await import('@/test/motion-mock')).motionMock())
vi.mock('@rerun/ui/iso-grid', () => ({ AgentBuddy: () => createElement('span') }))
vi.mock('@/components/ai-elements/message', () => ({ MessageResponse: () => null }))
vi.mock('@/components/chat/HitlReceipt', () => ({ HitlReceipt: () => null }))
vi.mock('@/components/chat/QuestionForm', () => ({ QuestionForm: () => null }))
vi.mock('@/components/chat/SecretRequestBlock', () => ({ SecretRequestBlock: () => null }))
vi.mock('@/components/chat/SkillProposalBlock', () => ({ SkillProposalBlock: () => null }))
vi.mock('@/components/chat/ActionApprovalBlock', () => ({ ActionApprovalBlock: () => null }))

const peeked = vi.hoisted(() => ({ peek: { state: 'loading' } as InboxPeek, answer: vi.fn<(text: string) => Promise<PeekAnswerOutcome>>() }))
vi.mock('@/hooks/useInboxPeek', () => ({ useInboxPeek: () => ({ peek: peeked.peek, answer: peeked.answer, decide: vi.fn() }) }))

const { CoworkerGlanceCard } = await import('./CoworkerGlance')

// One clock for the whole file: two cards of the same age keep the order they are given in.
const NOW = Date.now()
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const item = (patch: Partial<InboxItem>): InboxItem => ({ id: 'session-1', agentId: 'scout', agentName: 'Scout', engineSessionId: null, status: 'awaiting_approval', title: 'Q4 prospects', message: 'Send the intro email?', updatedAt: minutesAgo(3), ...patch }) as InboxItem
const ready = (pending: { kind: string; input: Record<string, unknown> }): InboxPeek => ({ state: 'ready', sessionId: 'session-1', peek: { pending: { toolCallId: 'call-1', ...pending }, ask: '', before: null, proposal: null } as never })

let container: HTMLDivElement
let root: Root
const onOpenItem = vi.fn()
const onMarkRead = vi.fn()

async function render(items: InboxItem[], handlers: { onMarkRead?: typeof onMarkRead } = { onMarkRead }, activity: GlanceActivity = { state: 'rest', text: null, at: null }) {
    await act(async () => root.render(createElement(CoworkerGlanceCard, { agentId: 'scout', name: 'Scout', items, activity, onOpenItem, onOpenChat: vi.fn(), ...handlers })))
}

const text = () => container.textContent ?? ''
const button = (label: string) => [...container.querySelectorAll('button')].find(candidate => candidate.textContent === label)
const press = async (key: string, target: EventTarget = document) => act(async () => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
const click = async (element: HTMLElement | undefined) => act(async () => element?.click())
const typeReply = async (value: string) => {
    const field = container.querySelector('input')!
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
        field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => container.querySelector('form')!.requestSubmit())
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    peeked.peek = { state: 'loading' }
    peeked.answer.mockReset().mockResolvedValue('sent')
    onOpenItem.mockReset()
    onMarkRead.mockReset()
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('CoworkerGlanceCard', () => {
    it('shows what blocks the coworker first, then an error, a mention and a finished run, the newest first among equals', async () => {
        const done = item({ id: 'done:1', status: 'done', title: 'Weekly report', updatedAt: minutesAgo(1), sessionIds: ['s9'] })
        const error = item({ id: 'error-1', status: 'error', title: 'Import failed', message: 'The CSV has no header', updatedAt: minutesAgo(2) })
        const mention = item({ id: 'mention:1', status: 'mentioned', title: 'Lena mentioned you', updatedAt: minutesAgo(0) })
        const olderRequest = item({ id: 'old', title: 'Older ask', updatedAt: minutesAgo(30) })
        const newerRequest = item({ id: 'new', title: 'Newer ask', updatedAt: minutesAgo(5) })
        await render([done, error, mention, olderRequest, newerRequest])
        const seen: string[] = [text()]
        for (let step = 0; step < 4; step++) {
            await press('ArrowRight')
            seen.push(text())
        }
        expect(seen.map(shown => ['Newer ask', 'Older ask', 'Import failed', 'Lena mentioned you', 'Weekly report'].find(title => shown.includes(title)))).toEqual(['Newer ask', 'Older ask', 'Import failed', 'Lena mentioned you', 'Weekly report'])
    })

    it('steps with the arrows, Home and End, but not while a field is typed in', async () => {
        await render([item({ id: 'a', title: 'First' }), item({ id: 'b', status: 'error', title: 'Second' }), item({ id: 'c', status: 'done', title: 'Third', sessionIds: ['s'] })])
        await press('End')
        expect(text()).toContain('Third')
        await press('Home')
        expect(text()).toContain('First')
        const field = document.createElement('input')
        document.body.append(field)
        await press('ArrowRight', field)
        expect(text()).toContain('First')
        field.remove()
        await press('ArrowDown')
        expect(text()).toContain('Second')
    })

    it('counts the cards of a coworker with many waiting instead of drawing a dot for each', async () => {
        const items = Array.from({ length: 41 }, (_, index) => item({ id: `session-${index}`, title: `Request ${index + 1}`, updatedAt: minutesAgo(index) }))
        await render(items)
        expect(text()).toContain('1 / 41')
        expect(container.querySelectorAll('[aria-label^="Go to step"]')).toHaveLength(0)
        await click(container.querySelector<HTMLButtonElement>('[aria-label="Next step"]') ?? undefined)
        expect(text()).toContain('2 / 41')
        await press('End')
        expect(text()).toContain('41 / 41')
        await click(button('Open chat'))
        expect(onOpenItem).toHaveBeenCalledWith(items[40])
    })

    it('answers one question in place, in the words of the question form', async () => {
        peeked.peek = ready({ kind: 'question', input: { question: 'Which city?' } })
        await render([item({ status: 'awaiting_question', title: 'Q4 prospects', message: 'Which city?' })])
        await typeReply('Lyon')
        expect(peeked.answer).toHaveBeenCalledWith('Here are my answers:\n\n**Which city?**\nLyon')
    })

    it('approves one action in place', async () => {
        peeked.peek = ready({ kind: 'approval', input: { approvals: [{ action: 'Send the intro email' }] } })
        await render([item({})])
        await click(button('Approve'))
        expect(peeked.answer.mock.calls[0][0]).toContain('1. **APPROVED** — Send the intro email')
    })

    it('holds Approve while the request is read, and leaves several approvals to the conversation', async () => {
        await render([item({})])
        expect(button('Approve')?.disabled).toBe(true)
        peeked.peek = ready({ kind: 'approval', input: { approvals: [{ action: 'One' }, { action: 'Two' }] } })
        await render([item({})])
        expect(button('Approve')).toBeUndefined()
        await click(button('Open chat'))
        expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-1' }))
    })

    it('marks an error as read only when the workspace offers it', async () => {
        const error = item({ id: 'error-1', status: 'error', title: 'Import failed' })
        await render([error])
        await click(button('Mark as read'))
        expect(onMarkRead).toHaveBeenCalledWith(error)
        await render([error], {})
        expect(button('Mark as read')).toBeUndefined()
    })

    it('keeps the card being read when the one settled before it leaves the list', async () => {
        const first = item({ id: 'a', status: 'error', title: 'First' })
        const second = item({ id: 'b', status: 'error', title: 'Second' })
        const third = item({ id: 'c', status: 'error', title: 'Third' })
        await render([first, second, third])
        await click(button('Mark as read'))
        expect(text()).toContain('Second')
        await render([second, third])
        expect(text()).toContain('Second')
    })

    it('reads what a request asks when it came without its words, and names its conversation once', async () => {
        peeked.peek = ready({ kind: 'question', input: { question: 'Which city?' } })
        await render([item({ status: 'awaiting_question', title: 'Plan for next week', message: null })])
        expect(text()).toContain('Which city?')
        expect(text().split('Plan for next week')).toHaveLength(2)
    })

    it('keeps the reply in its field when it did not go', async () => {
        peeked.peek = ready({ kind: 'question', input: { question: 'Which city?' } })
        peeked.answer.mockResolvedValue('busy')
        await render([item({ status: 'awaiting_question', message: 'Which city?' })])
        await typeReply('Lyon')
        expect(container.querySelector('input')!.value).toBe('Lyon')
    })

    it('says Working alone when the work has no name yet', async () => {
        await render([], {}, { state: 'working', text: null, at: null })
        expect(text()).toContain('Working')
        expect(text()).not.toContain('·')
    })
})
