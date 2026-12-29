import type { QueuedMessage } from '@rerun/contracts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { UIMessage } from 'ai'
import { useMemo, type ReactNode } from 'react'
import { Alert, AppState, Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { ApiError } from '@/api/client'
import { ConversationPane, type ChatCoworker } from '@/components/chat/ConversationPane'
import type { ThreadItem } from '@/components/chat/threads/general-threads'
import type { VoiceSender } from '@/components/chat/useVoiceMessage'

// What one conversation on screen shows and does, whatever page holds it: its loading, failed and
// empty states, the block that waits on an answer, what a send does while a run holds the
// conversation, and the queue it leaves behind. The chat hook and the queue are stood in for; the
// composer is the real one.

type ChatOptions = { onRefused?: (text: string, behindRunId: string | null) => void; onRunStarted?: (runId: string) => void; onSessionCreated?: (id: string) => void; initialSessionId: string | null }
type ChatState = { messages: UIMessage[]; busy: boolean; status: string; history: 'loading' | 'ready' | 'error'; fresh: boolean; error: Error | undefined; replayedError: string | null; sessionId: string | null }

const mockChat = {
    state: null as unknown as ChatState,
    options: null as ChatOptions | null,
    set: (_next: ChatState) => {},
    send: jest.fn(async (_text: string, _files?: unknown, _options?: unknown) => {}),
    stop: jest.fn(async () => true),
    retry: jest.fn(),
    regenerate: jest.fn(async () => {}),
    retryError: jest.fn(async () => {}),
    clearError: jest.fn(),
    loadOlder: jest.fn(async () => {}),
    activeRunId: jest.fn((): string | null => null),
}
const mockQueue = { queue: [] as QueuedMessage[], restoredIds: [] as string[], leavingId: null as string | null, enqueue: jest.fn(), remove: jest.fn(), leave: jest.fn(), accepted: jest.fn(), stayed: jest.fn(), promote: jest.fn(), move: jest.fn(), rebind: jest.fn(), clear: jest.fn() }
const mockDrafts = new Map<string, string>()
const mockUploadChatFile = jest.fn((..._args: unknown[]) => Promise.resolve(''))
const mockReturnKey = { press: () => {} }
const mockTakeover: { answer: ((text: string) => void) | null } = { answer: null }

jest.mock('@/chat/useCoworkerChat', () => {
    const { useState } = jest.requireActual<typeof import('react')>('react')
    return {
        useCoworkerChat: (options: ChatOptions) => {
            const [state, setState] = useState(() => mockChat.state)
            mockChat.set = setState
            mockChat.options = options
            const { send, stop, retry, regenerate, retryError, clearError, loadOlder, activeRunId } = mockChat
            return { ...state, send, stop, retry, regenerate, retryError, clearError, loadOlder, activeRunId, olderLeft: false, loadingOlder: false, runStartedAt: 0, setMessages: () => {} }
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
        HitlBlock: ({ pending, onAnswer, onDismiss }: { pending: { kind: string }; onAnswer: (text: string) => void; onDismiss: () => void }) =>
            createElement(View, { testID: 'hitl-block' }, createElement(Text, null, pending.kind), createElement(Pressable, { testID: 'hitl-answer', onPress: () => onAnswer('Yes, the Pro plan') }), createElement(Pressable, { testID: 'hitl-dismiss', onPress: onDismiss })),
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
const mockSkillProposalsFor = jest.fn()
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
// The attach menu is a SwiftUI host, which Jest cannot mount: its rows are drawn as plain buttons.
jest.mock('@/components/ui/NativeMenu', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Pressable, View } = jest.requireActual<typeof import('react-native')>('react-native')
    return {
        NativeMenu: ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) => createElement(View, null, trigger, children),
        MenuItem: ({ label, onPress }: { label: string; onPress: () => void }) => createElement(Pressable, { accessibilityLabel: label, accessibilityRole: 'button', onPress }),
        MenuToggle: () => null,
        MenuSection: ({ children }: { children: ReactNode }) => children,
        SubMenu: ({ children }: { children: ReactNode }) => children,
    }
})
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

const PULSE: ChatCoworker = { id: 'agent-1', kind: 'coworker', name: 'Pulse', role: '', status: 'idle' }
const FOREMAN: ChatCoworker = { id: 'foreman', kind: 'foreman', name: 'Chief of Staff', role: '', status: 'idle' }
const endpoints = { agentId: 'agent-1', sendPath: '/api/chat', sendBody: () => ({}), bornSessionOf: () => null, messages: async () => ({ messages: [], etag: null, updatedAt: null }), activeRun: async () => ({ runId: null }), stop: async () => {}, fileOwner: () => ({ kind: 'agent' as const, agentId: 'agent-1' }) }
const makeEndpoints = () => endpoints as never

const said = (id: string, role: 'user' | 'assistant', text: string): UIMessage => ({ id, role, parts: [{ type: 'text', text }] })
const asking: UIMessage = { id: 'a2', role: 'assistant', parts: [{ type: 'tool-ask_user', toolCallId: 'call-1', state: 'input-available', input: { questions: [{ question: 'Which plan?' }] } } as never] }
const callingUnknown: UIMessage = { id: 'a3', role: 'assistant', parts: [{ type: 'tool-future_tool', toolCallId: 'call-2', state: 'input-available', input: { reason: 'later' } } as never] }
const conversation = [said('u1', 'user', 'Hi Pulse'), said('a1', 'assistant', 'Hello Ada')]

function chatIs(state: Partial<ChatState>) {
    mockChat.state = { messages: conversation, busy: false, status: 'ready', history: 'ready', fresh: true, error: undefined, replayedError: null, sessionId: 's1', ...state }
}

type PaneOptions = Partial<{ coworker: ChatCoworker; status: Parameters<typeof ConversationPane>[0]['status']; initialMessage: string; threads: ThreadItem[]; onStatusChange: () => void; onRunFinished: () => void }>

function GeneralPane({ threads, ...props }: Parameters<typeof ConversationPane>[0] & { threads: ThreadItem[] }) {
    const threadFeed = useMemo(() => ({ threads, olderLeft: false, loadingOlder: false, loadOlder: async () => {} }), [threads])
    return <ConversationPane {...props} threadFeed={threadFeed} onOpenThread={() => {}} />
}

async function openPane({ coworker = PULSE, status = 'idle', initialMessage, threads, onStatusChange = () => {}, onRunFinished }: PaneOptions = {}) {
    const props = { coworker, makeEndpoints, initialSessionId: 's1', onSessionCreated: () => {}, models: null, status, onStatusChange, onRunFinished, webUrl: 'https://app.rerun.build', initialMessage }
    await render(<GestureHandlerRootView>{threads ? <GeneralPane {...props} threads={threads} /> : <ConversationPane {...props} />}</GestureHandlerRootView>)
    await act(async () => {})
}

// On Android the pane draws Expo UI's Jetpack Compose views, whose native module Jest does not have.
const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

const composerInput = () => screen.getByTestId('composer-input')

async function type(text: string) {
    await fireEvent.changeText(composerInput(), text)
}

beforeEach(() => {
    jest.clearAllMocks()
    mockChat.stop.mockResolvedValue(true)
    mockChat.activeRunId.mockReturnValue(null)
    mockQueue.queue = []
    mockQueue.restoredIds = []
    mockQueue.leavingId = null
    mockDrafts.clear()
    chatIs({})
})

describeOnIos('what a conversation shows', () => {
    it('shows a skeleton while its history loads', async () => {
        chatIs({ history: 'loading', messages: [] })
        await openPane()
        expect(screen.getByLabelText('Loading the conversation')).toBeTruthy()
    })

    it('says its history could not be loaded, and reads it again on Retry', async () => {
        chatIs({ history: 'error', messages: [] })
        await openPane()
        expect(screen.getByText('We could not load this conversation.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Retry'))
        expect(mockChat.retry).toHaveBeenCalledTimes(1)
    })

    it('shows the coworker’s empty state on a conversation with no message', async () => {
        chatIs({ messages: [] })
        await openPane()
        expect(screen.getByTestId('coworker-empty').props.children).toBe('awake')
        expect(composerInput()).toBeTruthy()
    })

    it('shows an offline coworker asleep', async () => {
        chatIs({ messages: [] })
        await openPane({ coworker: { ...PULSE, status: 'offline' } })
        expect(screen.getByTestId('coworker-empty').props.children).toBe('asleep')
    })

    it('shows the Chief of Staff’s own empty state', async () => {
        chatIs({ messages: [] })
        await openPane({ coworker: FOREMAN })
        expect(screen.getByTestId('foreman-empty')).toBeTruthy()
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('reads the skill proposals of a Chief of Staff conversation, as a coworker’s', async () => {
        await openPane({ coworker: FOREMAN })
        expect(mockSkillProposalsFor).toHaveBeenLastCalledWith('s1')
    })

    it('shows General’s threads instead of the empty state when it has no message yet', async () => {
        chatIs({ messages: [] })
        await openPane({ threads: [{ id: 't1', title: 'Webhook run', status: 'idle', source: 'trigger', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z', firstMessage: null }] })
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('shows the transcript', async () => {
        await openPane()
        expect(screen.getByText('Hello Ada')).toBeTruthy()
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('shows the run’s status while it works', async () => {
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        expect(screen.getByTestId('run-status')).toBeTruthy()
    })

    describe('the pull for a new conversation', () => {
        const hint = () => screen.queryByTestId('new-thread-pull')

        it('waits under the last message, without a word until the thread is pulled', async () => {
            await openPane()
            expect(hint()).toBeTruthy()
            expect(screen.queryByText('Swipe up for a new conversation')).toBeNull()
        })

        it('says nothing on a new empty conversation', async () => {
            chatIs({ messages: [], sessionId: null })
            await openPane()
            expect(hint()).toBeNull()
        })

        it('says nothing while a run works', async () => {
            chatIs({ busy: true, status: 'streaming' })
            await openPane({ status: 'working' })
            expect(hint()).toBeNull()
        })

        it('says nothing while a card waits on an answer', async () => {
            chatIs({ messages: [...conversation, asking] })
            await openPane({ status: 'awaiting_question' })
            expect(hint()).toBeNull()
        })
    })

    it('shows the error the run ended on, and asks again from it', async () => {
        chatIs({ error: new Error('The provider is overloaded') })
        await openPane({ status: 'error' })
        expect(screen.getByText('The provider is overloaded')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('error-card'))
        expect(mockChat.retryError).toHaveBeenCalledTimes(1)
    })

    describe('a conversation that stopped on an error before it was opened', () => {
        const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
        beforeEach(() => Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true }))
        afterEach(() => Object.defineProperty(AppState, 'currentState', appState))

        it('shows why it stopped, then sets it back to rest and reads the list again', async () => {
            const { acknowledgeAlert } = jest.requireMock<{ acknowledgeAlert: jest.Mock }>('@/api/chat')
            const onStatusChange = jest.fn()
            chatIs({ replayedError: 'Hit 5-hour usage limit' })
            await openPane({ status: 'error', onStatusChange })
            expect(screen.getByText('Hit 5-hour usage limit')).toBeTruthy()
            expect(acknowledgeAlert).toHaveBeenCalledTimes(1)
            expect(acknowledgeAlert).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: expect.any(Number) }), 's1')
            expect(onStatusChange).toHaveBeenCalledTimes(1)
        })

        it('stays in error while nothing on screen says why', async () => {
            const { acknowledgeAlert } = jest.requireMock<{ acknowledgeAlert: jest.Mock }>('@/api/chat')
            await openPane({ status: 'error' })
            expect(screen.queryByTestId('error-card')).toBeNull()
            expect(acknowledgeAlert).not.toHaveBeenCalled()
        })
    })
})

describeOnIos('an alert that waits to be read', () => {
    const chatApi = () => jest.requireMock<{ acknowledgeAlert: jest.Mock; runHeldMessage: jest.Mock }>('@/api/chat')
    const alerting = (input: { message: string; held?: true }) => [said('u1', 'user', 'Subject: Invitation'), { id: 'a1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'alert-1', state: 'output-available', input: { kind: 'info', ...input }, output: 'Delivered.' } as never] } satisfies UIMessage]
    const HELD = 'An email from someone outside the workspace is waiting.'

    describe.each([PULSE, FOREMAN])('on a message held before it ran, with $name', coworker => {
        beforeEach(() => chatIs({ messages: alerting({ message: HELD, held: true }) }))

        it('runs it anyway, then reads the conversation again to follow the run', async () => {
            const onStatusChange = jest.fn()
            await openPane({ coworker, status: 'awaiting_ack', onStatusChange })
            expect(screen.getByText('Message held')).toBeTruthy()
            expect(screen.getByText(HELD)).toBeTruthy()
            await fireEvent.press(screen.getByText('Run anyway'))
            expect(chatApi().runHeldMessage).toHaveBeenCalledTimes(1)
            expect(chatApi().runHeldMessage).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 7 }), 's1')
            expect(chatApi().acknowledgeAlert).not.toHaveBeenCalled()
            expect(mockChat.retry).toHaveBeenCalledTimes(1)
            expect(onStatusChange).toHaveBeenCalledTimes(1)
            await waitFor(() => expect(screen.queryByText('Run anyway')).toBeNull())
        })

        it('files it without running it', async () => {
            await openPane({ coworker, status: 'awaiting_ack' })
            await fireEvent.press(screen.getByText('Mark as read'))
            expect(chatApi().acknowledgeAlert).toHaveBeenCalledTimes(1)
            expect(chatApi().runHeldMessage).not.toHaveBeenCalled()
        })
    })

    it('reads the conversation again when a teammate ran it first', async () => {
        chatApi().runHeldMessage.mockResolvedValueOnce({ runId: null })
        chatIs({ messages: alerting({ message: HELD, held: true }) })
        await openPane({ status: 'awaiting_ack' })
        await fireEvent.press(screen.getByText('Run anyway'))
        expect(mockChat.retry).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(screen.queryByText('Run anyway')).toBeNull())
    })

    it.each([
        { error: new ApiError(409, 'The coworker is still working. Try again in a moment.', null, 'coworkerStillWorking'), shown: 'The coworker is still working. Try again in a moment.' },
        { error: new TypeError('Network request failed'), shown: 'Could not run this message. Try again in a moment.' },
    ])('says why it did not run and keeps both choices: $shown', async ({ error, shown }) => {
        chatApi().runHeldMessage.mockRejectedValueOnce(error)
        chatIs({ messages: alerting({ message: HELD, held: true }) })
        await openPane({ status: 'awaiting_ack' })
        await fireEvent.press(screen.getByText('Run anyway'))
        expect(screen.getByText(shown)).toBeTruthy()
        expect(mockChat.retry).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByText('Run anyway'))
        expect(chatApi().runHeldMessage).toHaveBeenCalledTimes(2)
    })

    it('offers nothing to run on a plain notification', async () => {
        chatIs({ messages: alerting({ message: 'The digest is ready.' }) })
        await openPane({ status: 'awaiting_ack' })
        expect(screen.getByText('Notification')).toBeTruthy()
        expect(screen.getByText('Mark as read')).toBeTruthy()
        expect(screen.queryByText('Run anyway')).toBeNull()
    })
})

describeOnIos('a block that waits on an answer', () => {
    it('takes the composer’s place while the session waits on the person', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        expect(screen.getByTestId('hitl-block')).toBeTruthy()
        expect(screen.getByText('question')).toBeTruthy()
        expect(screen.queryByTestId('composer-input')).toBeNull()
    })

    it('sends its answer as a message', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        await fireEvent.press(screen.getByTestId('hitl-answer'))
        // It names its card: the hub refuses it once answered elsewhere (RER-1510).
        expect(mockChat.send).toHaveBeenCalledWith('Yes, the Pro plan', undefined, { answering: 'call-1' })
    })

    // RER-1775: its takeover.ended webhook carries the card's request_id.
    it('answers a takeover naming its card', async () => {
        const takingOver: UIMessage = { id: 'a4', role: 'assistant', parts: [{ type: 'tool-request_takeover', toolCallId: 'call-3', state: 'input-available', input: { url: 'https://shop.test/login', reason: 'Sign in' } } as never] }
        chatIs({ messages: [...conversation, takingOver] })
        await openPane({ status: 'awaiting_approval' })
        await act(async () => mockTakeover.answer?.('Handed back'))
        expect(mockChat.send).toHaveBeenCalledWith('Handed back', undefined, { answering: 'call-3' })
    })

    it('closes and stops the run when dismissed', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        await fireEvent.press(screen.getByTestId('hitl-dismiss'))
        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('hitl-block')).toBeNull()
    })

    it('stays closed on a session the hub says is idle', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'idle' })
        expect(screen.queryByTestId('hitl-block')).toBeNull()
        expect(composerInput()).toBeTruthy()
    })

    it('waits for the hub’s own copy of a transcript kept from the last visit', async () => {
        chatIs({ messages: [...conversation, asking], fresh: false })
        await openPane({ status: 'awaiting_question' })
        expect(screen.queryByTestId('hitl-block')).toBeNull()
    })

    it('names a call the app cannot draw, answered in the composer', async () => {
        chatIs({ messages: [...conversation, callingUnknown] })
        await openPane({ status: 'waiting_human' })
        expect(screen.getByTestId('unknown-call').props.children).toBe('future_tool')
        expect(composerInput()).toBeTruthy()
    })
})

describeOnIos('sending', () => {
    it('sends what was typed and empties the composer', async () => {
        await openPane()
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        expect(mockChat.send).toHaveBeenCalledWith('Hello', undefined)
        expect(composerInput().props.value).toBe('')
    })

    it('keeps the draft when the conversation is left and opened again', async () => {
        await openPane({ coworker: FOREMAN })
        await type('Half a question for the Chief of Staff')
        await screen.unmount()
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('Half a question for the Chief of Staff')
    })

    it('keeps each conversation’s own draft', async () => {
        await openPane({ coworker: FOREMAN })
        await type('For the Chief of Staff')
        await screen.unmount()
        await openPane({ coworker: PULSE })
        expect(composerInput().props.value).toBe('')
    })

    it('forgets the draft once it is sent', async () => {
        await openPane({ coworker: FOREMAN })
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await screen.unmount()
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('')
    })

    it('takes along what is typed while a new conversation is being born, and leaves the next one empty', async () => {
        chatIs({ messages: [], sessionId: null })
        await openPane({ coworker: FOREMAN })
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await type('And one more thing')
        await act(async () => mockChat.set({ ...mockChat.state, sessionId: 's9' }))
        await screen.unmount()

        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('')
        await screen.unmount()

        chatIs({ sessionId: 's9' })
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('And one more thing')
    })

    it('sends what the search asked once the history is in, and only once', async () => {
        chatIs({ messages: [] })
        await openPane({ initialMessage: 'Find my invoices' })
        await act(async () => mockChat.set({ ...mockChat.state, messages: [said('u9', 'user', 'Find my invoices')] }))
        expect(mockChat.send).toHaveBeenCalledTimes(1)
        expect(mockChat.send).toHaveBeenCalledWith('Find my invoices', undefined)
    })

    it('sends the files once when sent again while they upload', async () => {
        let arrive = (_path: string) => {}
        mockUploadChatFile.mockImplementation(() => new Promise<string>(resolve => (arrive = resolve)))
        await openPane()
        await fireEvent.press(screen.getByLabelText('Files'))
        await waitFor(() => expect(screen.getByText('brief.pdf')).toBeTruthy())
        await type('Here is the brief')
        await fireEvent(composerInput(), 'focus')
        await act(async () => {
            mockReturnKey.press()
            mockReturnKey.press()
            mockReturnKey.press()
        })
        expect(screen.getByLabelText('Send')).toBeBusy()
        expect(mockUploadChatFile).toHaveBeenCalledTimes(1)
        await act(async () => arrive('chat-uploads/brief.pdf'))
        await waitFor(() => expect(mockChat.send).toHaveBeenCalledTimes(1))
    })

    it('queues what is sent while a run holds the conversation, behind that run', async () => {
        chatIs({ busy: true, status: 'streaming' })
        mockChat.activeRunId.mockReturnValue('run-7')
        await openPane({ status: 'working' })
        await type('Later')
        await fireEvent.press(screen.getByLabelText('Send'))
        expect(mockQueue.enqueue).toHaveBeenCalledWith('Later', 'run-7')
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('queues a message the engine refused behind the run that held the conversation', async () => {
        await openPane()
        await act(async () => mockChat.options!.onRefused!('Hi again', 'run-1'))
        expect(mockQueue.enqueue).toHaveBeenCalledWith('Hi again', 'run-1')
    })

    it('stops the run, and says so when the hub could not', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        mockChat.stop.mockResolvedValue(false)
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        await fireEvent.press(screen.getByLabelText('Stop'))
        await act(async () => {})
        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(alert).toHaveBeenCalledWith('Could not stop this run', expect.any(String))
        alert.mockRestore()
    })
})

describeOnIos('a question on the side', () => {
    const voiceOf = () => jest.requireMock<{ mockComposerProps: { current: { voice?: VoiceSender } | null } }>('@/components/chat/Composer').mockComposerProps.current?.voice

    it('asks a spoken question on the side, without keeping its audio nor sending it to the conversation', async () => {
        const { askSideQuestion } = jest.requireMock<{ askSideQuestion: jest.Mock }>('@/api/side-question')
        const { uploadVoiceRecording } = jest.requireMock<{ uploadVoiceRecording: jest.Mock }>('@/api/uploads')
        await openPane({ status: 'working' })
        await type('/btw ')
        expect(screen.getByText('Ask without stopping Pulse')).toBeTruthy()

        const voice = voiceOf()
        expect(voice?.upload).toBeUndefined()
        await act(async () => voice?.send('How far along are you?'))

        expect(askSideQuestion).toHaveBeenCalledWith(expect.anything(), { kind: 'coworker', agentId: 'agent-1' }, 's1', 'How far along are you?', expect.anything())
        expect(uploadVoiceRecording).not.toHaveBeenCalled()
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('keeps the audio of a voice message outside of it', async () => {
        await openPane()
        expect(voiceOf()?.upload).toEqual(expect.any(Function))
    })
})

describeOnIos('the queue', () => {
    const waiting: QueuedMessage = { id: 'q1', text: 'Queued hello', createdAt: 0, behindRunId: 'run-1' }

    // RER-1768: on its way it leaves the strip but not the line; refused, it stays behind the run that refused it.
    it('sends what waits once the run is over, keeping it first in line until the hub names its run', async () => {
        mockQueue.queue = [waiting]
        await openPane()
        expect(mockChat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
        expect(mockQueue.leave).toHaveBeenCalledWith('q1')
        expect(screen.getByText('Queued hello')).toBeTruthy()
        mockQueue.leavingId = 'q1'
        await act(async () => mockChat.set({ ...mockChat.state }))
        expect(screen.queryByText('Queued hello')).toBeNull()
        await act(async () => mockChat.options!.onRefused!('Queued hello', 'run-2'))
        expect(mockQueue.enqueue).not.toHaveBeenCalled()
        expect(mockQueue.remove).not.toHaveBeenCalled()
        expect(mockQueue.rebind).toHaveBeenCalledWith('run-2')
        await act(async () => mockChat.options!.onRunStarted!('run-3'))
        expect(mockQueue.accepted).toHaveBeenCalledTimes(1)
    })

    it('leaves the queued message in line when the run that starts is a typed message', async () => {
        await openPane()
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await act(async () => mockChat.options!.onRunStarted!('run-4'))
        expect(mockQueue.accepted).not.toHaveBeenCalled()
    })

    it('holds what waits while a run is under way', async () => {
        mockQueue.queue = [waiting]
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('gives a queue found at opening back to the composer once its run is over', async () => {
        mockQueue.queue = [waiting]
        mockQueue.restoredIds = ['q1']
        await openPane()
        expect(mockChat.send).not.toHaveBeenCalled()
        expect(mockQueue.clear).toHaveBeenCalledTimes(1)
        expect(composerInput().props.value).toBe('Queued hello')
    })

    it('keeps a queue found at opening behind the run it waited on, and sends it from there', async () => {
        mockQueue.queue = [waiting]
        mockQueue.restoredIds = ['q1']
        mockChat.activeRunId.mockReturnValue('run-1')
        await openPane()
        expect(mockQueue.clear).not.toHaveBeenCalled()
        expect(mockChat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
    })
})

// A run that ends moves the plan's limits, so the chat reads the model chip's rings again, as the web does.
describeOnIos('a run that ends', () => {
    const runEnds = async (error?: Error) => {
        const onRunFinished = jest.fn()
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ onRunFinished })
        await act(async () => mockChat.set({ ...mockChat.state, busy: false, status: 'ready', error }))
        return onRunFinished
    }

    it('reads the model again once the run is over', async () => {
        expect(await runEnds()).toHaveBeenCalledTimes(1)
    })

    it('leaves it as it was when the run failed', async () => {
        expect(await runEnds(new Error('engine_down'))).not.toHaveBeenCalled()
    })
})
