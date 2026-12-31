import { mobileApi, type QueuedMessage } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import type { UIMessage } from 'ai'
import { useMemo } from 'react'
import { AppState, Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { ConversationPane, type ChatCoworker } from '@/components/chat/ConversationPane'
import type { ThreadItem } from '@/components/chat/threads/general-threads'

// One conversation on screen, for the tests of ConversationPane: the chat hook and the queue are stood in
// for, the composer is the real one. A test imports it before anything of the app, for its mocks to hold.

type ChatOptions = { onRefused?: (text: string, behindRunId: string | null) => void; onRunStarted?: (runId: string) => void; onSessionCreated?: (id: string) => void; initialSessionId: string | null }
type ChatState = { messages: UIMessage[]; busy: boolean; status: string; history: 'loading' | 'ready' | 'error'; fresh: boolean; error: Error | undefined; replayedError: string | null; sessionId: string | null }

export const mockChat = {
    state: null as unknown as ChatState,
    options: null as ChatOptions | null,
    set: (_next: ChatState) => {},
    send: jest.fn(async (_text: string, _files?: unknown, _options?: unknown) => {}),
    stop: jest.fn(async () => true),
    retry: jest.fn(),
    reread: jest.fn(async () => {}),
    regenerate: jest.fn(async () => {}),
    retryError: jest.fn(async () => {}),
    clearError: jest.fn(),
    loadOlder: jest.fn(async () => {}),
    activeRunId: jest.fn((): string | null => null),
}
export const mockQueue = { queue: [] as QueuedMessage[], restoredIds: [] as string[], leavingId: null as string | null, editingId: null as string | null, startEdit: jest.fn(), cancelEdit: jest.fn(), saveEdit: jest.fn(), enqueue: jest.fn(), remove: jest.fn(), leave: jest.fn(), accepted: jest.fn(), stayed: jest.fn(), promote: jest.fn(), move: jest.fn(), rebind: jest.fn(), clear: jest.fn() }
const mockDrafts = new Map<string, string>()
export const mockUploadChatFile = jest.fn((..._args: unknown[]) => Promise.resolve(''))
export const mockReturnKey = { press: () => {} }
export const mockTakeover: { answer: ((text: string) => void) | null } = { answer: null }

jest.mock('@/chat/useCoworkerChat', () => {
    const { useState } = jest.requireActual<typeof import('react')>('react')
    return {
        useCoworkerChat: (options: ChatOptions) => {
            const [state, setState] = useState(() => mockChat.state)
            mockChat.set = setState
            mockChat.options = options
            const { send, stop, retry, reread, regenerate, retryError, clearError, loadOlder, activeRunId } = mockChat
            return { ...state, send, stop, retry, reread, regenerate, retryError, clearError, loadOlder, activeRunId, olderLeft: false, loadingOlder: false, runStartedAt: 0, setMessages: () => {} }
        },
    }
})
jest.mock('@/chat/useQueuedMessage', () => ({ useQueuedMessage: () => mockQueue }))
jest.mock('@/components/chat/EmptyStates', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native')
    return {
        CoworkerEmptyState: ({ asleep }: { asleep: boolean }) => createElement(Text, { testID: 'coworker-empty' }, asleep ? 'asleep' : 'awake'),
        ForemanEmptyState: () => createElement(Text, { testID: 'foreman-empty' }),
    }
})
jest.mock('@/components/chat/ErrorCard', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native')
    return {
        ErrorCard: ({ message, onRetry }: { message: string; onRetry?: () => void }) => createElement(Pressable, { testID: 'error-card', onPress: onRetry }, createElement(Text, null, message)),
        useErrorCardActions: () => ({ onReconnect: () => {}, onSwitchModel: () => {}, onConnect: () => {} }),
    }
})
jest.mock('@/components/chat/hitl/HitlBlock', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Pressable, Text, View } = jest.requireActual<typeof import('react-native')>('react-native')
    return {
        HitlBlock: ({ pending, onAnswer, onDismiss }: { pending: { kind: string }; onAnswer: (text: string) => void; onDismiss: () => void }) => createElement(View, { testID: 'hitl-block' }, createElement(Text, null, pending.kind), createElement(Pressable, { testID: 'hitl-answer', onPress: () => onAnswer('Yes, the Pro plan') }), createElement(Pressable, { testID: 'hitl-dismiss', onPress: onDismiss })),
        UnknownCallBlock: ({ call }: { call: { toolName: string } }) => createElement(Text, { testID: 'unknown-call' }, call.toolName),
    }
})
jest.mock('@/components/chat/hitl/widgets', () => ({ HITL_WIDGETS: { question: { maxVersion: 2, render: () => null }, takeover: { maxVersion: 1, render: () => null } } }))
jest.mock('@/components/chat/RunStatus', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native')
    return { RunStatus: ({ phase }: { phase: string }) => createElement(Text, { testID: 'run-status' }, phase) }
})
jest.mock('@/auth/AuthProvider', () => {
    const auth = { session: { access_token: 'token' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }
    return { useAuth: () => auth }
})
export const mockSkillProposalsFor = jest.fn()
jest.mock('@/chat/useSkillProposals', () => {
    const proposals = { proposals: new Map(), pinned: [], pinnedIds: new Set(), pendingId: null, decide: async () => {} }
    return {
        useSkillProposals: (sessionId: string | null) => {
            mockSkillProposalsFor(sessionId)
            return proposals
        },
    }
})
jest.mock('@/chat/useMessageFeedback', () => {
    const feedback = { ratingOf: () => null, rate: async () => {} }
    return { useMessageFeedback: () => feedback }
})
jest.mock('@/data/useMemberProfiles', () => {
    const profileOf = () => undefined
    return { useMemberProfiles: () => profileOf }
})
jest.mock('@/data/useCoworkerSkills', () => {
    const skills: unknown[] = []
    return { useCoworkerSkills: () => skills }
})
jest.mock('@/data/useMentionComputers', () => {
    const computers: unknown[] = []
    return { useMentionComputers: () => computers }
})
jest.mock('@/data/useMentionMembers', () => {
    const members: unknown[] = []
    return { useMentionMembers: () => members }
})
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => null }))
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => null, useUpgrade: () => null }))
jest.mock('@/data/InboxProvider', () => ({ useInbox: () => ({ state: 'loading', markRead: () => {} }) }))
jest.mock('@/data/local-cache', () => ({
    cachedBoard: () => ({ read: () => null }),
    cachedForeman: () => ({ read: () => null }),
    cachedDraft: (workspaceId: number, conversation: string) => {
        const key = `${workspaceId}-${conversation}`
        return { read: () => mockDrafts.get(key) ?? null, save: (text: string) => mockDrafts.set(key, text), forget: () => mockDrafts.delete(key) }
    },
}))
jest.mock('@/components/chat/screen/useAgentScreen', () => {
    const screen = { status: 'idle', uri: null, attachWebView: () => {}, onMessage: () => {}, frames: null, mirror: () => {} }
    return { useAgentScreen: () => screen }
})
jest.mock('@/components/chat/screen/useTakeoverRequest', () => ({
    useTakeoverRequest: (_agentId: string, _name: string, _pending: unknown, onAnswer: (text: string) => void) => {
        mockTakeover.answer = onAnswer
        return undefined
    },
}))
jest.mock('@/notifications/push', () => ({ askForPushOnce: async () => {}, setConversationOnScreen: () => {} }))
jest.mock('@/api/uploads', () => ({ uploadChatFile: (...args: unknown[]) => mockUploadChatFile(...args), uploadVoiceRecording: jest.fn(async () => 'chat/voice.m4a'), transcribeRecording: jest.fn(async () => 'How far along are you?') }))
// The real composer, its props kept: a recording cannot run in Jest, so the test drives its sender.
jest.mock('@/components/chat/Composer', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const actual = jest.requireActual<typeof import('@/components/chat/Composer')>('@/components/chat/Composer')
    const lastProps: { current: Parameters<typeof actual.Composer>[0] | null } = { current: null }
    return {
        ...actual,
        mockComposerProps: lastProps,
        Composer: (props: Parameters<typeof actual.Composer>[0]) => {
            lastProps.current = props
            return createElement(actual.Composer, props)
        },
    }
})
jest.mock('@/api/side-question', () => ({ askSideQuestion: jest.fn(async () => 'Halfway.') }))
// The hardware Return key sends as the Send button does, without a press of its own to wrap in act():
// the test sends several times while the files are still on their way.
jest.mock('@/chat/composer-paste', () => ({
    ...jest.requireActual('@/chat/composer-paste'),
    addPasteImagesListener: () => () => {},
    addHardwareReturnListener: (listener: () => void) => {
        mockReturnKey.press = listener
        return () => {}
    },
}))
jest.mock('expo-document-picker', () => ({
    getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///cache/brief.pdf', name: 'brief.pdf', mimeType: 'application/pdf', size: 2048 }] }),
}))
jest.mock('@/api/chat', () => ({ acknowledgeAlert: jest.fn(async () => {}), runHeldMessage: jest.fn(async () => ({ runId: 'run-held' })), cancelSubRun: jest.fn(async () => {}), fetchRoutineOffer: jest.fn(async () => null), decideRoutineOffer: jest.fn(async () => null), fetchRoutineRuns: jest.fn(async () => []) }))
jest.mock('@/lib/analytics', () => ({ track: () => {} }))
jest.mock('expo-router', () => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react')
    return { router: { push: jest.fn() }, useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) }
})
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('react-native-webview', () => ({ WebView: () => null }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Polyline: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape }
})

export const PULSE: ChatCoworker = { id: 'agent-1', kind: 'coworker', name: 'Pulse', role: '', status: 'idle' }
export const FOREMAN: ChatCoworker = { id: 'foreman', kind: 'foreman', name: 'Chief of Staff', role: '', status: 'idle' }
const endpoints = { agentId: 'agent-1', sendPath: mobileApi.sendChatMessage.path, sendBody: () => ({}), bornSessionOf: () => null, messages: async () => ({ messages: [], etag: null, updatedAt: null }), activeRun: async () => ({ runId: null }), stop: async () => {}, fileOwner: () => ({ kind: 'agent' as const, agentId: 'agent-1' }) }
const makeEndpoints = () => endpoints as never

export const said = (id: string, role: 'user' | 'assistant', text: string): UIMessage => ({ id, role, parts: [{ type: 'text', text }] })
export const asking: UIMessage = { id: 'a2', role: 'assistant', parts: [{ type: 'tool-ask_user', toolCallId: 'call-1', state: 'input-available', input: { questions: [{ question: 'Which plan?' }] } } as never] }
export const callingUnknown: UIMessage = { id: 'a3', role: 'assistant', parts: [{ type: 'tool-future_tool', toolCallId: 'call-2', state: 'input-available', input: { reason: 'later' } } as never] }
export const conversation = [said('u1', 'user', 'Hi Pulse'), said('a1', 'assistant', 'Hello Ada')]

export function chatIs(state: Partial<ChatState>) {
    mockChat.state = { messages: conversation, busy: false, status: 'ready', history: 'ready', fresh: true, error: undefined, replayedError: null, sessionId: 's1', ...state }
}

type PaneOptions = Partial<{ coworker: ChatCoworker; status: Parameters<typeof ConversationPane>[0]['status']; initialMessage: string; threads: ThreadItem[]; onStatusChange: () => void; onRunFinished: () => void }>

function GeneralPane({ threads, ...props }: Parameters<typeof ConversationPane>[0] & { threads: ThreadItem[] }) {
    const threadFeed = useMemo(() => ({ threads, olderLeft: false, loadingOlder: false, loadOlder: async () => {} }), [threads])
    return <ConversationPane {...props} threadFeed={threadFeed} onOpenThread={() => {}} />
}

export async function openPane({ coworker = PULSE, status = 'idle', initialMessage, threads, onStatusChange = () => {}, onRunFinished }: PaneOptions = {}) {
    const props = { coworker, makeEndpoints, initialSessionId: 's1', onSessionCreated: () => {}, models: null, status, onStatusChange, onRunFinished, webUrl: 'https://app.rerun.build', initialMessage }
    await render(<GestureHandlerRootView>{threads ? <GeneralPane {...props} threads={threads} /> : <ConversationPane {...props} />}</GestureHandlerRootView>)
    await act(async () => {})
}

// On Android the pane draws Expo UI's Jetpack Compose views, whose native module Jest does not have.
export const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

export function withAppInForeground() {
    const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
    beforeEach(() => Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true }))
    afterEach(() => Object.defineProperty(AppState, 'currentState', appState))
}

export const composerInput = () => screen.getByTestId('composer-input')

export async function type(text: string) {
    await fireEvent.changeText(composerInput(), text)
}

beforeEach(() => {
    jest.clearAllMocks()
    mockChat.stop.mockResolvedValue(true)
    mockChat.activeRunId.mockReturnValue(null)
    mockQueue.queue = []
    mockQueue.restoredIds = []
    mockQueue.leavingId = null
    mockQueue.editingId = null
    mockDrafts.clear()
    chatIs({})
})
