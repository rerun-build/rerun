// @vitest-environment happy-dom
import { act, createElement, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { UIMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// RER-1126: on a long Chief of Staff conversation, every streamed chunk (one every 80 ms) redrew the whole
// stack, tool calls and all, so typing and scrolling waited behind it. Only the message being written redraws.

type ViewProps = { message: UIMessage; renderToolPart?: (part: ToolPart) => ReactNode }
type ToolPart = { type: string; toolName: string; toolCallId: string; state: string; input?: unknown }

const views = vi.hoisted(() => ({ draws: [] as string[], last: new Map<string, ViewProps>() }))
const NO_AGENTS = vi.hoisted(() => [] as never[])

vi.mock('@/components/chat/MessageView', async () => {
    const { memo } = await import('react')
    return {
        MessageView: memo(function DrawnMessageView(props: ViewProps) {
            views.draws.push(props.message.id)
            views.last.set(props.message.id, props)
            return null
        }),
        UnderText: ({ children }: { children?: ReactNode }) => children,
    }
})
vi.mock('./widgets/AgentPickerCard', () => ({ AgentPickerCard: () => null }))
vi.mock('./widgets/EngineRequestBlock', () => ({ EngineRequestBlock: () => null }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('./useForemanMentionAgents', () => ({ useForemanMentionAgents: () => NO_AGENTS }))

const { ForemanChatLayer } = await import('./ForemanChatLayer')

const TURNS = 75
const showAgents = (toolCallId: string, agentId: string): ToolPart => ({ type: 'tool-show_agents', toolName: 'show_agents', toolCallId, state: 'input-available', input: { agents: [{ agentId }] } })

function conversation(): UIMessage[] {
    return Array.from({ length: TURNS }, (_, i) => [
        { id: `u${i}`, role: 'user', parts: [{ type: 'text', text: `Question ${i}` }] },
        { id: `a${i}`, role: 'assistant', parts: [{ type: 'text', text: `Answer ${i}` }, ...(i === 3 ? [showAgents('call-old', 'agent-old')] : [])] },
    ]).flat() as UIMessage[]
}

const withLast = (messages: UIMessage[], parts: unknown[]) => [...messages.slice(0, -1), { ...messages.at(-1)!, parts: parts as UIMessage['parts'] }]

const panelProps = { restored: true, streaming: true, onWidgetAnswer: vi.fn(), onWidgetDismiss: vi.fn(), onSuggestion: vi.fn(), onPrefill: vi.fn(), onStopTask: vi.fn(), actions: { onRegenerate: vi.fn(), onRate: vi.fn(), ratingOf: () => null } }

function pickedAgents(messageId: string, part: ToolPart): string[] {
    const card = views.last.get(messageId)?.renderToolPart?.(part) as ReactElement<{ children: ReactElement<{ picks: { agentId: string }[] }> }>
    return card.props.children.props.picks.map(pick => pick.agentId)
}

let container: HTMLDivElement
let root: Root
const draw = (props: Record<string, unknown>) => act(() => root.render(createElement(ForemanChatLayer, { ...panelProps, ...props } as unknown as Parameters<typeof ForemanChatLayer>[0])))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    views.draws.length = 0
    views.last.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('a streamed chunk on a long Chief of Staff conversation', () => {
    it('redraws only the message being written', () => {
        const messages = conversation()
        draw({ messages })
        views.draws.length = 0
        draw({ messages: withLast(messages, [{ type: 'text', text: 'Answer 74, a little longer' }]) })
        expect(views.draws).toEqual([`a${TURNS - 1}`])
    })

    it('keeps the shortcut card of an earlier message, and folds a new call into the card being written', () => {
        const messages = conversation()
        draw({ messages })
        draw({ messages: withLast(messages, [{ type: 'text', text: 'Here they are' }, showAgents('call-new', 'agent-a')]) })
        draw({ messages: withLast(messages, [{ type: 'text', text: 'Here they are' }, showAgents('call-new', 'agent-a'), showAgents('call-recap', 'agent-b')]) })

        expect(pickedAgents('a3', showAgents('call-old', 'agent-old'))).toEqual(['agent-old'])
        expect(pickedAgents(`a${TURNS - 1}`, showAgents('call-new', 'agent-a'))).toEqual(['agent-a', 'agent-b'])
        expect(views.last.get(`a${TURNS - 1}`)?.renderToolPart?.(showAgents('call-recap', 'agent-b'))).toBeNull()
    })

    it('takes an engine question out of the stack once it is pending', () => {
        const question: ToolPart = { type: 'tool-ask_user', toolName: 'ask_user', toolCallId: 'call-ask', state: 'input-available', input: { question: 'Which one?' } }
        const messages = withLast(conversation(), [{ type: 'text', text: 'One question' }, question])
        draw({ messages })
        expect(views.last.get(`a${TURNS - 1}`)?.renderToolPart?.(question)).toBeUndefined()

        draw({ messages, streaming: false, pending: { toolName: 'ask_user', toolCallId: 'call-ask', input: question.input } })
        expect(views.last.get(`a${TURNS - 1}`)?.renderToolPart?.(question)).toBeNull()
    })
})
