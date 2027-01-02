import type { UIMessage } from 'ai'
import { act, createElement as h, type ComponentProps, type ReactNode, type Ref } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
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
const { forgetLastKnown } = await import('@/lib/reads/last-known')
const { fakeChat } = await import('@/test/fake-use-chat')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export type Props = ComponentProps<typeof AgentChat>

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

// Closes the chat the way a switch to another coworker does.
function leave() {
    act(() => root?.unmount())
    container?.remove()
    root = null
    container = null
}

function setUpAgentChat() {
    forgetLastKnown()
    history.fetchSessionSnapshot.mockResolvedValue(EMPTY_SNAPSHOT)
    history.fetchSessionTail.mockResolvedValue({ messages: [], olderCursor: null, from: null })
    history.fetchSessionPage.mockResolvedValue({ messages: [], olderCursor: null })
}

function tearDownAgentChat() {
    leave()
    ui.composer = null
    ui.transcript = null
    ui.edge = null
    localStorage.clear()
    fakeChat.reset()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
}

export { actions, ASKED, click, composer, EMPTY_SNAPSHOT, fakeChat, find, history, leave, mount, post, REFUSED, said, seen, settle, setUpAgentChat, shownIds, SPEND_ASKED, TAKEOVER_ASKED, tearDownAgentChat, ui }
