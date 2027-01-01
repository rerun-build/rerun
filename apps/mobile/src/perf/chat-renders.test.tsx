import { act, fireEvent, render, screen } from '@testing-library/react-native'
import type { ThreadActivity } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { Platform } from 'react-native'
import { useEffect, useMemo, useState } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { ConversationPane } from '@/components/chat/ConversationPane'
import type { ThreadItem } from '@/components/chat/threads/general-threads'

import { longTranscript, withStreamedReply } from './long-transcript'
import { countRenders, stopCountingRenders, type RenderCounts } from './renders'

// What a conversation of 200 messages redraws while someone types, scrolls, or reads a reply arrive.
// Typing and scrolling redraw no message; a streamed reply redraws the message it writes and no other.

type MockChatState = { messages: UIMessage[]; busy: boolean; status: string }

const mockChat = {
    state: { messages: [], busy: false, status: 'ready' } as MockChatState,
    set: (_next: MockChatState) => {},
}

jest.mock('@/chat/useCoworkerChat', () => {
    const { useState } = jest.requireActual<typeof import('react')>('react')
    const stable = { regenerate: async () => {}, activeRunId: () => null, send: async () => {}, stop: async () => {}, retry: () => {} }
    return {
        useCoworkerChat: () => {
            const [state, setState] = useState(mockChat.state)
            mockChat.set = setState
            return { ...stable, ...state, runStartedAt: 0, error: undefined, sessionId: 'perf-session', history: 'ready', fresh: true }
        },
    }
})
jest.mock('@/auth/AuthProvider', () => {
    const auth = { session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }
    return { useAuth: () => auth }
})
const mockActivities = { set: (_next: ReadonlyMap<string, ThreadActivity>) => {} }
jest.mock('@/components/chat/threads/useThreadActivities', () => {
    const { useState } = jest.requireActual<typeof import('react')>('react')
    return {
        useThreadActivities: () => {
            const [activities, setActivities] = useState<ReadonlyMap<string, ThreadActivity>>(() => new Map())
            mockActivities.set = setActivities
            return activities
        },
    }
})
jest.mock('@/chat/useQueuedMessage', () => {
    const queue = { queue: [], restoredIds: [], editingId: null, startEdit: () => {}, cancelEdit: () => {}, saveEdit: () => {}, enqueue: () => {}, remove: () => {}, promote: () => {}, move: () => {}, rebind: () => {}, clear: () => {} }
    return { useQueuedMessage: () => queue }
})
jest.mock('@/chat/useSkillProposals', () => {
    const proposals = { proposals: new Map(), pinned: [], pinnedIds: new Set(), pendingId: null, decide: async () => {} }
    return { useSkillProposals: () => proposals }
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
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => null }))
jest.mock('@/data/InboxProvider', () => ({ useInbox: () => ({ state: 'loading', markRead: () => {} }) }))
jest.mock('@/data/local-cache', () => ({
    cachedBoard: () => ({ read: () => null }),
    cachedForeman: () => ({ read: () => null }),
    cachedDraft: () => ({ read: () => null, save: () => {}, forget: () => {} }),
}))
jest.mock('@/components/chat/screen/useAgentScreen', () => {
    const screen = { status: 'idle', uri: null, attachWebView: () => {}, onMessage: () => {}, frames: null, mirror: () => {} }
    return { useAgentScreen: () => screen }
})
jest.mock('@/components/chat/screen/useTakeoverRequest', () => ({ useTakeoverRequest: () => undefined }))
jest.mock('@/notifications/push', () => ({ askForPushOnce: async () => {}, setConversationOnScreen: () => {} }))
jest.mock('@/api/uploads', () => ({}))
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
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape }
})

const coworker = { id: 'agent-perf', kind: 'coworker' as const, name: 'Pulse', role: '', status: 'idle' as const }
const endpoints = { agentId: 'agent-perf', sendPath: '/api/chat', sendBody: () => ({}), bornSessionOf: () => null, messages: async () => ({ messages: [], etag: null, updatedAt: null }), activeRun: async () => ({ runId: null }), stop: async () => {}, fileOwner: () => ({ kind: 'agent' as const, agentId: 'agent-perf' }) }
const makeEndpoints = () => endpoints
const noop = () => {}

async function openLongConversation(messages = longTranscript()) {
    mockChat.state = { messages, busy: false, status: 'ready' }
    await render(
        <GestureHandlerRootView>
            <ConversationPane coworker={coworker} makeEndpoints={makeEndpoints} initialSessionId="perf-session" onSessionCreated={noop} models={null} status="idle" onStatusChange={noop} webUrl="https://app.rerun.build" />
        </GestureHandlerRootView>,
    )
    await act(async () => {})
}

// General's 30 newest threads, opened after its last message, as the list reads them: new objects at every read.
function generalThreads(): ThreadItem[] {
    const after = Date.parse('2026-11-20T00:00:00Z')
    return Array.from({ length: 30 }, (_, i) => ({ id: `perf-thread-${i}`, title: `Webhook run ${i}`, status: 'idle', source: 'trigger', automationName: 'sales-alerts', outcome: null, originAgentName: null, createdAt: new Date(after - i * 30 * 60_000).toISOString(), updatedAt: new Date(after - i * 30 * 60_000).toISOString(), firstMessage: null }))
}

const threadList = { set: (_threads: ThreadItem[]) => {} }

function General() {
    const [threads, set] = useState(generalThreads)
    useEffect(() => {
        threadList.set = set
    }, [])
    const threadFeed = useMemo(() => ({ threads, olderLeft: false, loadingOlder: false, loadOlder: async () => {} }), [threads])
    return <ConversationPane coworker={coworker} makeEndpoints={makeEndpoints} initialSessionId="perf-session" onSessionCreated={noop} models={null} status="idle" onStatusChange={noop} webUrl="https://app.rerun.build" threadFeed={threadFeed} onOpenThread={noop} />
}

async function openGeneral(messages: UIMessage[]) {
    mockChat.state = { messages, busy: false, status: 'ready' }
    await render(
        <GestureHandlerRootView>
            <General />
        </GestureHandlerRootView>,
    )
    await act(async () => {})
}

async function measure(label: string, action: () => Promise<void>): Promise<RenderCounts> {
    const counts = countRenders()
    const startedAt = performance.now()
    await action()
    const result = counts()
    stopCountingRenders()
    console.log(`${label} in ${Math.round(performance.now() - startedAt)} ms`, result)
    return result
}

const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

describeOnIos('a conversation of 200 messages', () => {
    afterEach(stopCountingRenders)

    it('opens on its last messages, the earlier ones drawn as the thread is scrolled up to them', async () => {
        const counts = await measure('opening 200 messages', () => openLongConversation())
        expect(counts.MessageView ?? 0).toBeLessThanOrEqual(40)
    })

    it('redraws its messages within budget while someone types', async () => {
        await openLongConversation()
        const input = screen.getByTestId('composer-input')
        const counts = await measure('typing 10 characters', async () => {
            for (const draft of ['H', 'He', 'Hel', 'Hell', 'Hello', 'Hello ', 'Hello t', 'Hello th', 'Hello the', 'Hello there']) await fireEvent.changeText(input, draft)
        })
        expect(counts.MessageView ?? 0).toBe(0)
        expect(counts.Markdown ?? 0).toBe(0)
    })

    it('redraws its messages within budget while the thread scrolls', async () => {
        await openLongConversation()
        const thread = screen.getByTestId('conversation-thread')
        // The conversation opens on its last message, so its header is already folded when the person scrolls.
        await fireEvent.scroll(thread, { nativeEvent: { contentOffset: { x: 0, y: 4000 }, contentSize: { width: 390, height: 20_000 }, layoutMeasurement: { width: 390, height: 844 } } })
        const counts = await measure('scrolling 10 events', async () => {
            for (let step = 1; step <= 10; step++) await fireEvent.scroll(thread, { nativeEvent: { contentOffset: { x: 0, y: 4000 - step * 120 }, contentSize: { width: 390, height: 20_000 }, layoutMeasurement: { width: 390, height: 844 } } })
        })
        expect(counts.MessageView ?? 0).toBe(0)
        expect(counts.Markdown ?? 0).toBe(0)
        expect(counts.ConversationPane ?? 0).toBeLessThanOrEqual(1)
    })

    it('redraws no thread row of General while a reply streams in or its list is read again', async () => {
        const messages = longTranscript()
        await openGeneral(messages)
        const counts = await measure('streaming 10 chunks in General', async () => {
            for (let chunk = 1; chunk <= 10; chunk++) await act(async () => mockChat.set({ messages: withStreamedReply(messages, chunk * 24), busy: true, status: 'streaming' }))
            await act(async () => threadList.set(generalThreads()))
        })
        expect(counts.ThreadBranch ?? 0).toBe(0)
    })

    it('redraws only the row whose coworker moves on to something else', async () => {
        await openGeneral(longTranscript())
        await act(async () => threadList.set(generalThreads().map((thread, i) => (i < 3 ? { ...thread, status: 'working' } : thread))))
        await act(async () => mockActivities.set(new Map([0, 1, 2].map(i => [`perf-thread-${i}`, { act: 'thinking', label: 'Thinking' }]))))
        const counts = await measure('one activity changing in General', async () => {
            await act(async () => mockActivities.set(new Map([0, 1, 2].map(i => [`perf-thread-${i}`, i === 1 ? { act: 'writing', label: 'Writing' } : { act: 'thinking', label: 'Thinking' }]))))
        })
        expect(counts.ThreadBranch).toBe(1)
        expect(counts.MessageView ?? 0).toBe(0)
    })

    it('redraws its messages within budget while a reply streams in', async () => {
        const messages = longTranscript()
        await openLongConversation(messages)
        const counts = await measure('streaming 10 chunks', async () => {
            for (let chunk = 1; chunk <= 10; chunk++) await act(async () => mockChat.set({ messages: withStreamedReply(messages, chunk * 24), busy: true, status: 'streaming' }))
        })
        // The first chunk adds the reply and wakes the answer before it, whose buttons wait for the run.
        expect(counts.MessageView ?? 0).toBeLessThanOrEqual(12)
        expect(counts.Markdown ?? 0).toBeLessThanOrEqual(20)
    })
})
