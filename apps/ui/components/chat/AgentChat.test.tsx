// @vitest-environment happy-dom
import { HITL_CANCELLED } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { act, createElement as h, type ComponentProps, type ReactElement, type ReactNode, type Ref } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunReconnectTarget } from '@/hooks/useRunReconnect'

// What a coworker's conversation does, pinned through its props and the hooks it leans on before it
// is split: the transcript, the composer and the cards around it are stand-ins that hand their
// callbacks back to the test.

type Captured = Record<string, unknown>

const seen = vi.hoisted(() => {
    const leave = vi.fn()
    return { leave, view: vi.fn((_sessionId: string) => leave) }
})

const ui = vi.hoisted(() => ({
    composer: null as Captured | null,
    composerHandle: { restore: vi.fn((_text: string) => true), sync: vi.fn(), focus: vi.fn() },
    transcript: null as Captured | null,
    voice: null as { drafts: unknown[]; send?: unknown } | null,
    edge: null as Captured | null,
    reconnect: null as (() => RunReconnectTarget | null) | null,
    askPermission: vi.fn(),
    mentionInputRef: { current: null },
    textareaProps: { onKeyDown: () => {} },
    noCommands: [] as unknown[],
    arriveRef: { current: null },
    features: { modelPicker: true, aiProviders: true, credits: true },
    session: { workspace: { id: 'workspace-1', subscription_status: 'active', rerun_credit_paused_at: null }, user: { id: 'user-1' }, organizationStaff: false, role: 'admin' },
    connections: { connections: [], boxDefault: null, grokOffered: false },
    connectors: { map: new Map() },
    proposals: { proposals: new Map(), pinned: [], pinnedIds: new Set(), pendingId: null, decide: vi.fn(), seed: vi.fn(), refresh: vi.fn(async () => {}) },
    feedback: { rate: vi.fn(), votes: new Map(), dialogOpen: false, dialogRating: null, onDialogOpenChange: vi.fn(), submitDetails: vi.fn() },
    messageActions: { wrap: undefined, selectedId: null, regenerateReply: vi.fn(), onComposerKeyDown: vi.fn(), dialog: null },
    quoteReply: { context: null, quoteFrom: vi.fn(), quote: null, clear: vi.fn(), showSource: vi.fn() },
    quoteSelection: { pending: null, take: vi.fn() },
    settings: { openAiProviders: vi.fn(), reconnectAiProvider: vi.fn(), addAiProvider: vi.fn() },
    picker: { request: vi.fn() },
    profileOf: () => null,
    errorText: () => 'refused',
}))

const actions = vi.hoisted(() => ({
    cancelRunAction: vi.fn(async (_agentId: string, _runId: string) => true),
    getRunAction: vi.fn(async (_agentId: string, _runId: string): Promise<{ status: string; error?: string } | null> => null),
    updateAgentConfigAction: vi.fn(async () => ({ success: true })),
    acknowledgeSessionAlertAction: vi.fn(async () => {}),
    cancelSessionRunsAction: vi.fn(async (_sessionId: string) => true),
    fetchSessionActiveRun: vi.fn(async (_sessionId: string): Promise<string | null> => null),
    finalizeSessionAction: vi.fn(async () => {}),
    restoreConversationAction: vi.fn(async () => ({ ok: true })),
    runHeldMessageAction: vi.fn(async () => ({ ok: true, ran: true, runId: 'run-held' })),
}))

const EMPTY_SNAPSHOT = { messages: [], olderCursor: null, usage: null, lastError: null, activeRunId: null, proposals: [] }

const history = vi.hoisted(() => ({
    fetchSessionSnapshot: vi.fn(),
    fetchSessionTail: vi.fn(),
    fetchSessionPage: vi.fn(),
}))

vi.mock('@ai-sdk/react', async () => ({ useChat: (await import('@/test/fake-use-chat')).useFakeChat }))

vi.mock('motion/react', async () => (await import('@/test/motion-mock')).motionMock())

vi.mock('@/components/ai-elements/conversation', () => ({
    CHAT_THREAD_COLUMN: '',
    Conversation:({ contextRef, children }: { contextRef: { current: unknown }; children: ReactNode }) => {
        contextRef.current = { scrollRef: { current: null }, contentRef: { current: null }, scrollToBottom: () => {}, stopScroll: () => {} }
        return h('div', null, children)
    },
    ConversationContent: ({ children }: { children: ReactNode }) => h('div', null, children),
    ConversationEmptyState: ({ children }: { children: ReactNode }) => h('div', { 'data-empty': '' }, children),
    ConversationScrollButton: () => null,
}))
vi.mock('@/components/ai-elements/message', () => ({
    Message: ({ children }: { children: ReactNode }) => h('div', null, children),
    MessageContent: ({ children }: { children: ReactNode }) => h('div', null, children),
}))
vi.mock('@/components/ai-elements/suggestion', () => ({
    Suggestions: ({ children }: { children: ReactNode }) => h('div', null, children),
    Suggestion: ({ suggestion, onClick }: { suggestion: string; onClick: (text: string) => void }) => h('button', { 'data-suggestion': suggestion, onClick: () => onClick(suggestion) }),
}))
vi.mock('@/components/ai-elements/context', () => ({ Context: () => null }))
vi.mock('@/components/agent/ModelSelector', () => ({ ModelSelector: () => null }))
vi.mock('@/components/chat/ChatComposer', async () => {
    const { useImperativeHandle } = await import('react')
    return {
        ChatComposer: (props: Captured) => {
            ui.composer = props
            useImperativeHandle(props.ref as Ref<unknown>, () => ui.composerHandle)
            return h('div', { 'data-composer': '' })
        },
    }
})
vi.mock('@/components/chat/voice-draft/VoiceDraftList', () => ({ VoiceDraftList: (props: NonNullable<typeof ui.voice>) => void (ui.voice = props) }))
vi.mock('@/components/chat/ChatTranscript', () => ({
    ChatTranscript: (props: Captured) => {
        ui.transcript = props
        return null
    },
}))
vi.mock('@/components/chat/OlderMessagesEdge', () => ({
    OlderMessagesEdge: (props: Captured) => {
        ui.edge = props
        return null
    },
}))
vi.mock('@/components/chat/QuestionForm', () => ({
    QuestionForm: ({ onSend, onCancel }: { onSend: (text: string) => void; onCancel: () => void }) =>
        h('div', { 'data-hitl': 'question' }, h('button', { 'data-action': 'answer', onClick: () => onSend('Small') }), h('button', { 'data-action': 'dismiss', onClick: onCancel })),
}))
vi.mock('@/components/chat/ProviderErrorNotice', () => ({
    ProviderErrorNotice: ({ kind, onRetry }: { kind: string; onRetry?: () => void }) => h('div', { 'data-notice': kind }, onRetry ? h('button', { 'data-action': 'retry', onClick: onRetry }) : null),
}))
vi.mock('@rerun/cloud/billing.client', () => ({ BudgetExhaustedNotice: () => h('div', { 'data-notice': 'budget' }) }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<Record<string, unknown>>()), isClaudePlanOffered: () => false, isLifetimePlan: () => false }))
vi.mock('@/lib/engine/ai-sources', async importOriginal => ({ ...(await importOriginal<Record<string, unknown>>()), rerunCreditOf: () => ({ paused: false, budgetMicros: 10_000_000, usedMicros: 0 }) }))
vi.mock('@/components/chat/LimitPauseDivider', () => ({ LimitPauseDivider: () => h('div', { 'data-notice': 'limit' }) }))
vi.mock('@/components/chat/ActionApprovalBlock', () => ({ ActionApprovalBlock: () => h('div', { 'data-hitl': 'approval' }) }))
vi.mock('@/components/chat/AlertBlock', () => ({ AlertBlock: () => h('div', { 'data-alert': '' }) }))
vi.mock('@/components/chat/McpSignInBlock', () => ({ McpSignInBlock: () => h('div', { 'data-hitl': 'mcp' }) }))
vi.mock('@/components/chat/SecretRequestBlock', () => ({ SecretRequestBlock: () => h('div', { 'data-hitl': 'secret' }) }))
vi.mock('@/components/chat/ChatScreen', async () => {
    const { runUsesScreen } = await import('@rerun/contracts')
    return {
        ChatScreen: ({ onTakeoverDone, onTakeoverSkip }: { onTakeoverDone: (summary: string) => void; onTakeoverSkip: () => void }) =>
            h('div', { 'data-screen': '' }, h('button', { 'data-action': 'takeover-done', onClick: () => onTakeoverDone('Handed back') }), h('button', { 'data-action': 'takeover-skip', onClick: onTakeoverSkip })),
        useChatScreenSlot: (messages: Parameters<typeof runUsesScreen>[0], running: boolean, takeoverAsked: boolean) => ({ shown: (running && runUsesScreen(messages)) || takeoverAsked, onThread: false, setOnThread: () => {} }),
    }
})
vi.mock('@/components/chat/ComposerSubscriptionCta', () => ({ ComposerSubscriptionCta: () => null }))
vi.mock('@/components/chat/InstallGate', () => ({ InstallGate: () => h('div', { 'data-install-gate': '' }) }))
vi.mock('@/components/chat/SkillProposalDock', () => ({ SkillProposalDock: () => null }))
vi.mock('@/components/chat/ChatActivityLoader', () => ({ ChatActivityLoader: () => h('div', { 'data-loader': '' }) }))
vi.mock('@/components/chat/MessageFeedbackDialog', () => ({ MessageFeedbackDialog: () => null }))
vi.mock('@/components/chat/MentionAutocomplete', () => ({
    mentionMenuBox: () => ({}),
    useMentionAutocomplete: () => ({ inputRef: ui.mentionInputRef, menu: null, tokens: [], commands: ui.noCommands, textareaProps: ui.textareaProps }),
}))
vi.mock('@/components/chat/quote/QuoteSelectionPill', () => ({ QuoteSelectionPill: () => null, useQuoteSelection: () => ui.quoteSelection }))
vi.mock('@/components/chat/quote/useQuoteReply', () => ({ QuoteReplyContext: ({ children }: { children: ReactNode }) => children, useQuoteReply: () => ui.quoteReply }))
vi.mock('@/components/chat/message-actions/useMessageActions', () => ({ useMessageActions: () => ui.messageActions }))
vi.mock('@/components/services/ServiceSuggestionBlock', () => ({ ServiceSuggestionBlock: () => h('div', { 'data-hitl': 'service' }) }))
vi.mock('@/components/chat/spend/SpendRequestBlock', () => ({
    SpendRequestBlock: ({ onSubmit }: { onSubmit: (decision: { purpose: string; decision: 'approved' }) => void }) => h('div', { 'data-hitl': 'spend' }, h('button', { 'data-action': 'approve-spend', onClick: () => onSubmit({ purpose: 'Enrich 40 leads', decision: 'approved' }) })),
}))
vi.mock('@/components/chat/computer/ComputerAccessBlock', () => ({ ComputerAccessBlock: () => h('div', { 'data-hitl': 'computer' }) }))
vi.mock('@/components/chat/computer/ComputerLinkBlock', () => ({ ComputerLinkBlock: () => h('div', { 'data-hitl': 'computerLink' }) }))
vi.mock('@/components/chat/feature-request/FeatureRequestBlock', () => ({ FeatureRequestBlock: () => h('div', { 'data-hitl': 'feature' }) }))
vi.mock('@/components/chat/feature-request/FeatureRequestConversation', () => ({ FeatureRequestConversationProvider: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/computers/useMentionComputers', () => ({ useMentionComputers: () => ({ computers: [], refresh: vi.fn() }) }))
vi.mock('@/components/ui/skeleton', () => ({ SkeletonChat: () => h('div', { 'data-skeleton': '' }) }))
vi.mock('@/components/brand/useWorkspaceManager', () => ({ useWorkspaceManager: () => null }))
vi.mock('@/components/workspace/workspace-features', () => ({ useModelsOnOrganizationKey: () => false, useWorkspaceFeature: (feature: keyof typeof ui.features) => ui.features[feature], useWorkspaceFeatures: () => ui.features }))
vi.mock('@rerun/ui/iso-grid', () => ({ AgentBuddy: () => null }))
vi.mock('@rerun/ui/primitives', () => ({ scrollFadeMask: () => undefined, useScrollEdges: () => ({ top: 0, bottom: 0 }) }))
vi.mock('@rerun/analytics/client', () => ({ track: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

vi.mock('@/app/api/_actions/agent.actions', () => ({ cancelRunAction: actions.cancelRunAction, getRunAction: actions.getRunAction, updateAgentConfigAction: actions.updateAgentConfigAction }))
vi.mock('@/app/api/_actions/session.actions', () => ({
    acknowledgeSessionAlertAction: actions.acknowledgeSessionAlertAction,
    cancelSessionRunsAction: actions.cancelSessionRunsAction,
    fetchSessionActiveRun: actions.fetchSessionActiveRun,
    finalizeSessionAction: actions.finalizeSessionAction,
    restoreConversationAction: actions.restoreConversationAction,
    runHeldMessageAction: actions.runHeldMessageAction,
}))
vi.mock('@/lib/chat/session-snapshot', async importOriginal => ({ ...(await importOriginal<Record<string, unknown>>()), ...history }))

vi.mock('@/hooks/useRunReconnect', () => ({
    useRunReconnect: ({ start }: { start: () => RunReconnectTarget | null }) => {
        ui.reconnect = start
        return false
    },
}))
vi.mock('@/hooks/useTranscriptCatchUp', () => ({ useTranscriptCatchUp: () => {} }))
vi.mock('@/hooks/useSessionLimitPause', () => ({ useSessionLimitPause: () => null }))
vi.mock('@/hooks/useAgentBuddyMood', () => ({ useAgentBuddyMood: () => 'idle' }))
vi.mock('@/hooks/useConnectorServices', () => ({ useConnectorServices: () => ui.connectors }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanPickAgentModel: () => true, useRefusalOnAgent: () => null }))
vi.mock('@/hooks/useSideQuestion', () => ({ useSideQuestion: () => ({}), useSideQuestionCommands: () => ui.noCommands }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn(), useWorkspaceConnections: () => ui.connections }))
vi.mock('@/hooks/useArriveByTop', () => ({ useArriveByTop: () => ui.arriveRef }))
vi.mock('@/hooks/useMemberProfiles', () => ({ useMemberProfiles: () => ui.profileOf }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => ui.errorText, useThrownText: () => ui.errorText, RefusalError: class extends Error {} }))
vi.mock('@/hooks/useMessageFeedback', () => ({ useMessageFeedback: () => ui.feedback }))
vi.mock('@/hooks/useAgentSkillSummaries', () => ({ invalidateAgentSkillSummaries: vi.fn() }))
vi.mock('@/hooks/useSkillProposals', () => ({ useSkillProposals: () => ui.proposals }))
vi.mock('@/stores/model-picker.store', () => ({ useModelPickerStore: (select: (state: unknown) => unknown) => select(ui.picker) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: (select: (state: unknown) => unknown) => select(ui.settings) }))
vi.mock('@/stores/notifications.store', () => ({ useNotificationsStore: (select: (state: unknown) => unknown) => select({ askPermission: ui.askPermission }) }))
vi.mock('@/stores/mentions.store', () => ({ useMentionsStore: Object.assign((select: (state: unknown) => unknown) => select({ mentions: [] }), { getState: () => ({ readConversation: vi.fn() }) }) }))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: Object.assign(() => undefined, { getState: () => ({ view: seen.view }) }) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ui.session, useOptionalSession: () => ui.session }))
vi.mock('@/app/api/_actions/routine-offer.actions', () => ({ readRoutineOfferAction: vi.fn(async () => null), decideRoutineOfferAction: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn(async () => ({ data: null })) }))
vi.mock('@/lib/notifications/browser', () => ({ browserPermission: () => 'granted' }))

const { AgentChat } = await import('@/components/chat/AgentChat')
const { fakeChat } = await import('@/test/fake-use-chat')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Props = ComponentProps<typeof AgentChat>

const said = (id: string, role: 'user' | 'assistant', text: string) => ({ id, role, parts: [{ type: 'text', text }] }) as UIMessage
const ASK = { type: 'tool-ask_user', toolCallId: 'call-ask', state: 'input-available', input: { questions: [{ question: 'Which sizes?', options: ['Small', 'Large'] }] } }
const ASKED = [said('engine-u1', 'user', 'Make the pack'), { id: 'engine-a1', role: 'assistant', parts: [ASK] } as UIMessage]
const SPEND = { type: 'tool-request_spend', toolCallId: 'call-spend', state: 'output-available', input: { purpose: 'Enrich 40 leads' }, output: { quote: { totalMicros: 1200000, lines: [] } } }
const SPEND_ASKED = [said('engine-u1', 'user', 'Enrich my leads'), { id: 'engine-a1', role: 'assistant', parts: [SPEND] } as UIMessage]
const TAKEOVER = { type: 'tool-request_takeover', toolCallId: 'call-takeover', state: 'input-available', input: { url: 'https://shop.test/login', reason: 'Sign in' } }
const TAKEOVER_ASKED = [said('engine-u1', 'user', 'Order the parts'), { id: 'engine-a1', role: 'assistant', parts: [TAKEOVER] } as UIMessage]
const REFUSED = new Error('{"error":"run_in_flight"}')

let root: Root | null = null
let container: HTMLDivElement | null = null

async function settle() {
    for (let i = 0; i < 4; i++) await act(async () => await new Promise(resolve => setTimeout(resolve, 0)))
}

async function mount(overrides: Partial<Props> = {}) {
    const props: Props = { uid: 'tab-1', active: true, agentId: 'agent-1', agentName: 'Odin', sessionId: 'session-1', onSessionCreated: vi.fn(), ...overrides }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => root!.render(h(AgentChat, props)))
    await settle()
    return {
        props,
        rerender: async (next: Partial<Props>) => {
            Object.assign(props, next)
            await act(async () => root!.render(h(AgentChat, { ...props })))
            await settle()
        },
    }
}

const find = (selector: string) => container!.querySelector<HTMLElement>(selector)
const click = async (selector: string) => {
    await act(async () => find(selector)!.click())
    await settle()
}
const shownIds = () => (ui.transcript!.messages as UIMessage[]).map(message => message.id)
const composer = () => ui.composer as { onSend: (text: string) => void; onStop: () => void; queue: { items: { text: string }[]; enqueue: (text: string) => void } }

// The transport the chat was built with, posting one message the way `useChat` does.
async function post(text: string, headers: Record<string, string>) {
    const fetchMock = vi.fn(async () => new Response(new ReadableStream({ start: controller => controller.close() }), { headers }))
    vi.stubGlobal('fetch', fetchMock)
    const transport = fakeChat.options!.transport as { sendMessages: (options: Record<string, unknown>) => Promise<unknown> }
    await act(async () => {
        await transport.sendMessages({ chatId: 'chat-tab-1', messages: [said('m1', 'user', text)], abortSignal: undefined, trigger: 'submit-message', messageId: undefined })
    })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    return { url, body: JSON.parse(String(init.body)) as Record<string, unknown> }
}

describe('AgentChat', () => {
    beforeEach(() => {
        history.fetchSessionSnapshot.mockResolvedValue(EMPTY_SNAPSHOT)
        history.fetchSessionTail.mockResolvedValue({ messages: [], olderCursor: null, from: null })
        history.fetchSessionPage.mockResolvedValue({ messages: [], olderCursor: null })
    })
    afterEach(() => {
        act(() => root?.unmount())
        container?.remove()
        root = null
        container = null
        ui.composer = null
        ui.transcript = null
        ui.edge = null
        localStorage.clear()
        fakeChat.reset()
        vi.clearAllMocks()
        vi.unstubAllGlobals()
    })

    it('opens on the last turns of the conversation and reads older ones as the person scrolls up', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')], olderCursor: 'cursor-1' })
        history.fetchSessionPage.mockResolvedValue({ messages: [said('engine-u0', 'user', 'Earlier')], olderCursor: null })
        await mount()

        expect(history.fetchSessionSnapshot).toHaveBeenCalledWith('session-1')
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1'])
        expect(ui.edge!.olderLeft).toBe(true)

        await act(async () => (ui.edge!.onLoad as () => void)())
        await settle()

        expect(history.fetchSessionPage).toHaveBeenCalledWith('session-1', 'engine-u1')
        expect(shownIds()[0]).toBe('engine-u0')
    })

    it('reads the conversation only while it is on screen, not behind another coworker', async () => {
        const { rerender } = await mount({ onScreen: false })
        expect(seen.view).not.toHaveBeenCalled()

        await rerender({ onScreen: true })
        expect(seen.view).toHaveBeenCalledExactlyOnceWith('session-1')
        expect(seen.leave).not.toHaveBeenCalled()

        await rerender({ onScreen: false })
        expect(seen.leave).toHaveBeenCalledTimes(1)
    })

    it("offers to start General over under its context gauge, told how full the context is; a thread's gauge offers nothing", async () => {
        const answered = { id: 'engine-a1', role: 'assistant', parts: [{ type: 'text', text: 'Done' }], metadata: { usage: { inputTokens: 174_000, context: { usedTokens: 174_000, maxTokens: 200_000 } }, model: 'gpt-5', provider: 'openai' } } as UIMessage
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Report'), answered] })
        const generalReset = { request: vi.fn(), reportContext: vi.fn() }
        const { rerender } = await mount({ generalReset })

        expect(generalReset.reportContext).toHaveBeenLastCalledWith(87)
        const gauge = () => ui.composer!.contextSlot as ReactElement<{ action?: ReactElement<{ onReset: () => void }> }>
        gauge().props.action!.props.onReset()
        expect(generalReset.request).toHaveBeenCalledTimes(1)

        await rerender({ generalReset: undefined })
        expect(gauge().props.action).toBeFalsy()
    })

    it('sends a typed message signed by its author, and only once while the first has not left', async () => {
        await mount()
        act(() => {
            composer().onSend('Hello')
            composer().onSend('Hello')
        })
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(1)
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Hello', metadata: { authorId: 'user-1' } }, undefined)
    })

    it('posts only the new message with the coworker, the conversation and the model, and adopts the conversation the hub opened', async () => {
        const onSessionCreated = vi.fn()
        const onSessionInserted = vi.fn()
        await mount({ sessionId: null, onSessionCreated, onSessionInserted })

        const { url, body } = await post('Hi', { 'X-Session-Id': 'session-new', 'X-Run-Id': 'run-1' })

        expect(url).toBe('/api/chat')
        expect(body).toMatchObject({ agentId: 'agent-1', sessionId: null, text: 'Hi' })
        expect(body).not.toHaveProperty('messages')
        expect(onSessionCreated).toHaveBeenCalledWith('session-new')
        expect(onSessionInserted).toHaveBeenCalledWith({ id: 'session-new', agentId: 'agent-1', originAgentId: null, status: 'working' })

        const target = ui.reconnect!()
        expect(target?.runId).toBe('run-1')
        await target!.getRun()
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
    })

    it('gives a typed message the conversation refused back to the composer', async () => {
        await mount()
        act(() => composer().onSend('Hello'))
        await act(async () => fakeChat.update({ status: 'error', error: REFUSED }))

        expect(ui.composerHandle.restore).toHaveBeenCalledWith('Hello')
    })

    it('holds a message while the coworker works, sends it once it is free, and puts it back first in line when refused', async () => {
        const onMessageSent = vi.fn()
        const chat = await mount({ sessionWorking: true, onMessageSent })

        act(() => composer().queue.enqueue('Later'))
        expect(composer().queue.items.map(item => item.text)).toEqual(['Later'])
        expect(fakeChat.sendMessage).not.toHaveBeenCalled()

        await chat.rerender({ sessionWorking: false })
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Later', metadata: { authorId: 'user-1' } }, { body: { queued: true } })
        expect(composer().queue.items).toEqual([])
        expect(onMessageSent).toHaveBeenCalled()

        // Another device started a run meanwhile: the board reads the conversation as working again.
        await chat.rerender({ sessionWorking: true })
        await act(async () => fakeChat.update({ status: 'error', error: REFUSED }))
        expect(composer().queue.items.map(item => item.text)).toEqual(['Later'])
        expect(ui.composerHandle.restore).not.toHaveBeenCalled()
        expect(fakeChat.clearError).toHaveBeenCalled()
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(1)

        // RER-1768: the refusal does not hold the queue for good, the message leaves again once that run ends.
        await chat.rerender({ sessionWorking: false })
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(2)
        expect(fakeChat.sendMessage).toHaveBeenLastCalledWith({ text: 'Later', metadata: { authorId: 'user-1' } }, { body: { queued: true } })
    })

    it('stops the run on the engine, the conversation with it', async () => {
        const onSessionStatusChange = vi.fn()
        await mount({ onSessionStatusChange })
        await post('Hi', { 'X-Run-Id': 'run-1' })

        await act(async () => composer().onStop())
        await settle()

        expect(fakeChat.stop).toHaveBeenCalled()
        expect(onSessionStatusChange).toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.finalizeSessionAction).toHaveBeenCalledWith('session-1', 'idle')
        // One call: a browser runs its server actions one after the other, so two would add their waits up.
        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-1' })
        expect(actions.cancelRunAction).not.toHaveBeenCalled()
    })

    it('waits for the hub to name a run it just started before stopping it', async () => {
        await mount()
        let answer: (res: Response) => void = () => {}
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => (answer = resolve))))
        const transport = fakeChat.options!.transport as { sendMessages: (options: Record<string, unknown>) => Promise<unknown> }
        let sent: Promise<unknown> = Promise.resolve()
        await act(async () => {
            sent = transport.sendMessages({ chatId: 'chat-tab-1', messages: [said('m1', 'user', 'Hi')], abortSignal: undefined, trigger: 'submit-message', messageId: undefined })
        })

        await act(async () => composer().onStop())
        expect(actions.cancelSessionRunsAction).not.toHaveBeenCalled()

        await act(async () => {
            answer(new Response(new ReadableStream({ start: controller => controller.close() }), { headers: { 'X-Run-Id': 'run-2' } }))
            await sent
        })
        await settle()

        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-2' })
    })

    it('waits for the name of the next run too, while the tab still holds the id of the one before', async () => {
        await mount()
        await post('Hi', { 'X-Run-Id': 'run-1' })
        let answer: (res: Response) => void = () => {}
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => (answer = resolve))))
        const transport = fakeChat.options!.transport as { sendMessages: (options: Record<string, unknown>) => Promise<unknown> }
        let sent: Promise<unknown> = Promise.resolve()
        await act(async () => {
            sent = transport.sendMessages({ chatId: 'chat-tab-1', messages: [said('m2', 'user', 'And now?')], abortSignal: undefined, trigger: 'submit-message', messageId: undefined })
        })

        await act(async () => composer().onStop())
        expect(actions.cancelSessionRunsAction).not.toHaveBeenCalled()

        await act(async () => {
            answer(new Response(new ReadableStream({ start: controller => controller.close() }), { headers: { 'X-Run-Id': 'run-2' } }))
            await sent
        })
        await settle()

        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-2' })
    })

    it('says so when a run of the conversation did not stop, leaves it working and follows the run again', async () => {
        const { toast } = await import('sonner')
        const onSessionStatusChange = vi.fn()
        await mount({ onSessionStatusChange })
        await post('Hi', { 'X-Run-Id': 'run-1' })
        actions.cancelSessionRunsAction.mockResolvedValueOnce(false)
        actions.getRunAction.mockResolvedValueOnce({ status: 'running' })

        await act(async () => composer().onStop())
        await settle()

        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(onSessionStatusChange).not.toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.finalizeSessionAction).not.toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
        expect(fakeChat.resumeStream).toHaveBeenCalled()
    })

    it('shows the question the coworker stopped on in place of the composer, and answers it with a message', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()

        expect(find('[data-hitl="question"]')).not.toBeNull()
        expect(find('[data-composer]')).toBeNull()
        expect(ui.transcript!.pendingHitlToolCallId).toBe('call-ask')

        await click('[data-action="answer"]')
        // It names its card: the hub refuses it once answered elsewhere (RER-1510).
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Small', metadata: { authorId: 'user-1' } }, { body: { answering: 'call-ask' } })
    })

    it('keeps a voice message that could not leave in sight behind a question, which is answered first', async () => {
        const { dropKeptRecordings, keepRecording } = await import('@/lib/voice/kept-recordings')
        const kept = { id: 'v1', userId: 'user-1', workspaceId: 'workspace-1' as unknown as number, conversation: 'session-1', createdAt: 1, blob: new Blob(['audio']), format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' }, durationMs: 1200, peaks: [0.5], keepsAudio: true, attachments: [], quote: null }
        await keepRecording(kept)
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()
        expect(ui.voice).toMatchObject({ drafts: [{ id: 'v1' }], send: undefined })
        await act(async () => dropKeptRecordings(() => true))
    })

    // RER-1598: a Send now left the session idle on the board, and Realtime never told it the next turn stopped on a card.
    it('shows the card of a turn this tab sent after the conversation read as idle', async () => {
        await mount({ sessionIdle: true })

        await act(async () => fakeChat.update({ status: 'submitted' }))
        await act(async () => fakeChat.update({ status: 'ready', messages: ASKED }))
        await settle()

        expect(find('[data-hitl="question"]')).not.toBeNull()
        expect(find('[data-composer]')).toBeNull()
    })

    it('keeps a card closed while the conversation reads as idle: on opening, and once it closes elsewhere after a turn of this tab', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        const chat = await mount({ sessionIdle: true })
        expect(find('[data-hitl="question"]')).toBeNull()

        await act(async () => fakeChat.update({ status: 'submitted' }))
        await act(async () => fakeChat.update({ status: 'ready' }))
        await chat.rerender({ sessionIdle: false })
        expect(find('[data-hitl="question"]')).not.toBeNull()

        await chat.rerender({ sessionIdle: true })
        expect(find('[data-hitl="question"]')).toBeNull()
    })

    it('answers a spend card naming the card it answers', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: SPEND_ASKED })
        await mount()

        await click('[data-action="approve-spend"]')
        await settle()
        expect(fakeChat.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('Enrich 40 leads') }), { body: { answering: 'call-spend' } })
    })

    it('leaves the spend card out once the organization closed the credits', async () => {
        ui.features.credits = false
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: SPEND_ASKED })
        await mount()
        await settle()
        ui.features.credits = true

        expect(find('[data-action="approve-spend"]')).toBeNull()
    })

    // RER-1775: its takeover.ended webhook carries the card's request_id.
    it.each([
        ['handed back', 'takeover-done', 'Handed back'],
        ['left to the coworker', 'takeover-skip', HITL_CANCELLED.takeover],
    ])('answers a takeover naming its card, %s', async (_, action, text) => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: TAKEOVER_ASKED })
        await mount()

        await click(`[data-action="${action}"]`)
        expect(fakeChat.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ text }), { body: { answering: 'call-takeover' } })
    })

    it('closing the question ends the run instead of answering it', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()

        await click('[data-action="dismiss"]')

        expect(find('[data-hitl="question"]')).toBeNull()
        expect(fakeChat.stop).toHaveBeenCalled()
        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', undefined)
        expect(fakeChat.sendMessage).not.toHaveBeenCalled()
    })

    it('says why a coworker turned the message away, and Retry sends the failed turn again', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'On it')] })
        await mount()
        await act(async () => fakeChat.update({ status: 'error', error: new Error('Coworker not configured or not found') }))

        expect(find('[data-notice="generic"]')).not.toBeNull()
        await click('[data-action="retry"]')
        expect(fakeChat.regenerate).toHaveBeenCalledWith({ messageId: 'engine-u1' })
    })

    it('shows the credit notice when the Rerun credit refused the turn', async () => {
        await mount()
        await act(async () => fakeChat.update({ status: 'error', error: new Error('Payment Required') }))

        expect(find('[data-notice="budget"]')).not.toBeNull()
    })

    it('shows the failure of a run that ended while nobody watched, read back with the conversation', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi')], lastError: 'Provider returned error' })
        await mount()

        expect(find('[data-notice="provider_error"]')).not.toBeNull()
    })

    it('attaches to the run the conversation was opened on and replays its stream', async () => {
        history.fetchSessionTail.mockResolvedValue({ messages: [said('engine-u1', 'user', 'Write the brief')], olderCursor: null, from: null })
        actions.getRunAction.mockResolvedValueOnce({ status: 'running' })
        await mount({ initialRunId: 'run-1' })

        expect(history.fetchSessionSnapshot).not.toHaveBeenCalled()
        expect(history.fetchSessionTail).toHaveBeenCalled()
        expect(shownIds()).toEqual(['engine-u1'])
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
        expect(fakeChat.resumeStream).toHaveBeenCalled()
    })
})
