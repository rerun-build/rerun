import { FOREMAN_AGENT_ID, FOREMAN_KICKOFF_MARKER, hubPath, mobilePages, type Conversation, type ResumeChat } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import { Alert } from 'react-native'

import { markConversationUnread } from '@/api/chat'
import { fetchForemanEngineFiles, fetchForemanState } from '@/api/foreman'
import { markInboxRead } from '@/api/inbox'
import { setPendingAsk } from '@/chat/pending-ask'
import { CoworkerChat } from '@/components/chat/CoworkerChat'
import { ForemanChat } from '@/components/chat/ForemanChat'
import type { ConversationActions } from '@/components/chat/threads/ConversationLongPress'
import { useAgentModels } from '@/data/useAgentModels'

// Which page a coworker's or the Chief of Staff's chat opens on (its General or one of its threads),
// what that page hands its conversation pane and its header, and when it marks a conversation read.
// The pane and the header are stood in for: what is checked is the page, not what they draw.

type PaneProps = Record<string, unknown> & { initialSessionId: string | null; onSessionCreated: (id: string) => void; onOpenThread?: (id: string) => void; aboveComposer?: unknown }
type HeaderProps = Record<string, unknown> & { conversation: unknown; onBack?: () => void; onOpenDetails?: () => void; threads?: { waiting: number; onOpen?: () => void } }
type PanelProps = { agentId: string; name: string; currentId: string | null; feed: unknown; actions: ConversationActions }
type ListState = { conversations: Conversation[]; loaded: boolean; fresh: boolean; reload: () => Promise<unknown> }

const mockPane = { props: null as PaneProps | null, mounts: [] as (string | null)[] }
const mockHeader = { props: null as HeaderProps | null }
const mockPanel = { props: null as PanelProps | null }
const mockList = { state: null as unknown as ListState, set: (_next: ListState) => {} }
const mockOpenChats = { resume: null as ResumeChat | null, options: null as unknown, agentId: null as string | null, select: jest.fn(), dismiss: jest.fn(), settle: jest.fn() }
const mockThreads = { agentId: null as string | null, feed: { threads: [], olderLeft: false, loadingOlder: false, loadOlder: async () => {}, setUnseen: jest.fn() } }
const mockChatBack = jest.fn()
const mockNavigation = { getState: () => ({ index: 0, routes: [{ name: 'chat/[id]', params: {} }] }), canGoBack: () => true }
const mockView = { value: { agent: { name: 'Pulse', description: 'Sales follow-ups', status: 'idle', disabledAt: null } }, reload: jest.fn() }
const mockFocusEffects = new Set<() => void | (() => void)>()
const mockForemanKept = { value: null as { surface: string } | null }

jest.mock('@/components/chat/ConversationPane', () => {
    const { createElement, useState } = jest.requireActual<typeof import('react')>('react')
    const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native')
    function ConversationPane(props: PaneProps) {
        mockPane.props = props
        useState(() => mockPane.mounts.push(props.initialSessionId))
        return createElement(View, null, createElement(Text, { testID: 'conversation-pane' }, props.initialSessionId ?? 'new'), props.aboveComposer as never)
    }
    return { BLUR_ABOVE_FOOTER: 32, ConversationPane }
})
jest.mock('@/components/layout/SideShell', () => ({ SideShell: ({ panel, children }: { panel: unknown; children: unknown }) => [panel, children] }))
jest.mock('@/components/chat/threads/ConversationsPanel', () => ({
    ConversationsPanel: (props: PanelProps) => {
        mockPanel.props = props
        return null
    },
}))
jest.mock('@/components/chat/ChatHeader', () => ({
    useChatHeaderHeight: () => 52,
    ChatHeader: (props: HeaderProps) => {
        mockHeader.props = props
        return null
    },
}))
jest.mock('@/components/chat/ResumeChatPill', () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react')
    const { Pressable } = jest.requireActual<typeof import('react-native')>('react-native')
    return { ResumeChatPill: ({ resume, onContinue }: { resume: ResumeChat; onContinue: (id: string) => void }) => createElement(Pressable, { testID: 'resume-pill', onPress: () => onContinue(resume.sessionId) }) }
})
jest.mock('@/components/chat/useCoworkerConversations', () => {
    const { useState } = jest.requireActual<typeof import('react')>('react')
    const useList = () => {
        const [state, set] = useState(() => mockList.state)
        mockList.set = set
        return state
    }
    return { useCoworkerConversations: useList, useForemanConversations: useList }
})
jest.mock('@/components/chat/useOpenChats', () => ({
    useOpenChats: (agentId: string, options: unknown) => {
        mockOpenChats.agentId = agentId
        mockOpenChats.options = options
        return { resume: mockOpenChats.resume, select: mockOpenChats.select, dismiss: mockOpenChats.dismiss, settle: mockOpenChats.settle }
    },
}))
jest.mock('@/components/chat/threads/useGeneralThreads', () => ({
    useGeneralThreads: (_caller: unknown, agentId: string) => {
        mockThreads.agentId = agentId
        return mockThreads.feed
    },
}))
jest.mock('@/auth/AuthProvider', () => {
    const auth = { session: { access_token: 'token' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }
    return { useAuth: () => auth }
})
jest.mock('@/api/inbox', () => ({ markInboxRead: jest.fn(async () => {}) }))
jest.mock('@/api/chat', () => ({ fetchAgentView: jest.fn(), renameConversation: jest.fn(), archiveConversation: jest.fn(), deleteConversation: jest.fn(), markConversationUnread: jest.fn(async () => {}) }))
jest.mock('@/api/foreman', () => ({ fetchForemanState: jest.fn(), fetchForemanEngineFiles: jest.fn(), fetchForemanConversations: jest.fn() }))
jest.mock('@/data/hub-store', () => ({ useHub: () => mockView }))
jest.mock('@/data/local-cache', () => ({ coworkerScreenPart: () => undefined, cachedForeman: () => ({ read: () => mockForemanKept.value }) }))
jest.mock('@/data/useAgentModels', () => ({ useAgentModels: jest.fn(() => ({ models: null, shown: undefined })) }))
jest.mock('@/data/useForemanName', () => ({ useForemanName: () => null, foremanLabel: (name: string | null) => name ?? 'Chief of Staff', rememberForemanName: jest.fn() }))
jest.mock('@/components/layout/useChatBack', () => ({ useChatBack: () => mockChatBack }))
jest.mock('@/components/orb/ForemanOrb', () => ({ ForemanOrb: () => null }))
jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://app.rerun.build' }, webHost: 'app.rerun.build' }))
jest.mock('@/lib/analytics', () => ({ track: () => {} }))
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('react-native-webview', () => ({ WebView: () => null }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Polyline: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape }
})
jest.mock('expo-router', () => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react')
    return {
        router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
        useFocusEffect: (effect: () => void | (() => void)) =>
            useEffect(() => {
                mockFocusEffects.add(effect)
                const leave = effect()
                return () => {
                    mockFocusEffects.delete(effect)
                    leave?.()
                }
            }, [effect]),
        useNavigation: () => mockNavigation,
    }
})

const AGENT = 'agent-1'
const WEB = 'https://app.rerun.build'

function conversation(id: string, extra: Partial<Conversation> = {}): Conversation {
    return { id, agentId: AGENT, engineSessionId: `engine-${id}`, title: `Title ${id}`, status: 'idle', source: 'dashboard', updatedAt: '2026-12-01T10:00:00Z', originAgentName: null, kind: 'thread', createdAt: '2026-12-01T09:00:00Z', ...extra }
}

const general = (id: string, extra: Partial<Conversation> = {}) => conversation(id, { kind: 'general', title: 'General', ...extra })

function listOf(conversations: Conversation[], extra: Partial<ListState> = {}) {
    mockList.state = { conversations, loaded: true, fresh: true, reload: mockReload, ...extra }
}

const mockReload = jest.fn(async () => {})
const pane = () => mockPane.props!
const header = () => mockHeader.props!

// The hub's answers land a few promises apart: the Chief of Staff's surface, then its engine's files.
async function settle() {
    for (let tick = 0; tick < 3; tick++) await act(async () => {})
}

beforeEach(() => {
    jest.clearAllMocks()
    mockPane.props = null
    mockPane.mounts = []
    mockHeader.props = null
    mockOpenChats.resume = null
    mockForemanKept.value = null
    listOf([])
})

describe('a coworker’s chat', () => {
    async function open(sessionId: string | null, options: { knownGeneralId?: string | null; focusMessageId?: string } = {}) {
        await render(<CoworkerChat agentId={AGENT} sessionId={sessionId} knownGeneralId={options.knownGeneralId} focusMessageId={options.focusMessageId} />)
        await settle()
    }

    it('opens General on the General the list names, with its threads and the back of the stack', async () => {
        listOf([general('g1'), conversation('t1')])
        await open('general')
        expect(pane().initialSessionId).toBe('g1')
        expect(pane().threadFeed).toBe(mockThreads.feed)
        expect(mockThreads.agentId).toBe(AGENT)
        expect(header().conversation).toEqual({ kind: 'general' })
        expect(header().onBack).toBe(mockChatBack)
        expect(header().threads?.waiting).toBe(0)
        expect(mockOpenChats.options).toEqual({ openedOn: null, activeId: null })
        expect(pane().webUrl).toBe(`${WEB}${hubPath(mobilePages.webApp, {}, { agent: AGENT })}`)
    })

    it('opens General on the id the Home already knew, before the list says it', async () => {
        listOf([], { loaded: false })
        await open('general', { knownGeneralId: 'g1' })
        expect(pane().initialSessionId).toBe('g1')
    })

    it('waits on a placeholder while nothing says which General to open', async () => {
        listOf([], { loaded: false })
        await open('general')
        expect(screen.queryByTestId('conversation-pane')).toBeNull()
        expect(screen.getByLabelText('Loading the conversation')).toBeTruthy()
    })

    it('opens a new General once the list is read and holds none', async () => {
        await open('general')
        expect(pane().initialSessionId).toBeNull()
    })

    it('opens General when the route names the General’s own id', async () => {
        listOf([general('g1')])
        await open('g1')
        expect(header().conversation).toEqual({ kind: 'general' })
        expect(pane().threadFeed).toBe(mockThreads.feed)
    })

    it('opens a thread on its own id, named in the header, back to its General', async () => {
        listOf([general('g1'), conversation('t1', { title: 'Invoices', status: 'working', limitResumesAt: '2026-12-02T00:00:00Z', originAgentName: 'Scout', originAgentId: 'agent-2' })])
        await open('t1', { focusMessageId: 'm9' })
        expect(pane().initialSessionId).toBe('t1')
        expect(pane().threadFeed).toBeUndefined()
        expect(pane().status).toBe('working')
        expect(pane().limitResumesAt).toBe('2026-12-02T00:00:00Z')
        expect(pane().updatedAt).toBe('2026-12-01T10:00:00Z')
        expect(pane().startedBy).toEqual({ agentId: 'agent-2', name: 'Scout' })
        expect(pane().focusMessageId).toBe('m9')
        expect(header().conversation).toEqual({ kind: 'thread', title: 'Invoices', loading: false })
        expect(header().running).toBe(true)
        expect(header().threads?.waiting).toBe(0)
        expect(mockOpenChats.options).toEqual({ openedOn: 't1', activeId: 't1' })
    })

    it('says the thread’s name is on its way while the list is not read yet', async () => {
        listOf([], { loaded: false })
        await open('t1')
        expect(header().conversation).toEqual({ kind: 'thread', title: null, loading: true })
    })

    it('hands the pane no version of the conversation until the hub sent the list on this visit', async () => {
        listOf([general('g1'), conversation('t1')], { fresh: false })
        await open('t1')
        expect(pane().updatedAt).toBeNull()
    })

    it('goes back from a thread to its General put in its place', async () => {
        listOf([general('g1'), conversation('t1')])
        await open('t1')
        await act(async () => header().onBack!())
        expect(router.replace).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'general', to: AGENT, general: 'g1', returning: '1' } })
    })

    it('opens a thread of General, its details, and holds its Conversations panel', async () => {
        listOf([general('g1')])
        await open('general')
        await act(async () => pane().onOpenThread!('t5'))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/chat/[id]', params: { id: 't5', to: AGENT } })
        await act(async () => header().onOpenDetails!())
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/coworker/[id]', params: { id: AGENT, name: 'Pulse', from: 'chat' } })
        expect(header().threads).toEqual({ waiting: 0 })
        expect(mockPanel.props).toMatchObject({ agentId: AGENT, name: 'Pulse', currentId: null, feed: mockThreads.feed })
    })

    it('marks an unread thread read once it is on screen', async () => {
        listOf([general('g1'), conversation('t1', { unseen: true })])
        await open('t1')
        expect(markInboxRead).toHaveBeenCalledTimes(1)
        expect(markInboxRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, ['t1'])
        expect(mockReload).toHaveBeenCalled()
    })

    it('marks an unread General read once it is on screen', async () => {
        listOf([general('g1', { unseen: true })])
        await open('general')
        expect(markInboxRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, ['g1'])
    })

    it('leaves a conversation that waits on the person unread', async () => {
        listOf([general('g1'), conversation('t1', { unseen: true, status: 'awaiting_question' })])
        await open('t1')
        expect(markInboxRead).not.toHaveBeenCalled()
    })

    // RER-1913
    describe('marking a conversation unread', () => {
        const markUnread = (id: string) => act(async () => mockPanel.props!.actions.onMarkUnread(id))
        const listSays = (conversations: Conversation[]) => act(async () => mockList.set({ ...mockList.state, conversations }))

        it('marks it on the hub and in the pages read, then reads the list again', async () => {
            listOf([general('g1'), conversation('t1')])
            await open('general')
            await markUnread('t1')
            expect(markConversationUnread).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, 't1')
            expect(mockThreads.feed.setUnseen).toHaveBeenCalledWith('t1', true)
            expect(mockReload).toHaveBeenCalled()
        })

        it('keeps the mark of the one on screen, and reads it when it is opened again', async () => {
            listOf([general('g1'), conversation('t1')])
            await open('t1')
            await markUnread('t1')
            await listSays([general('g1'), conversation('t1', { unseen: true })])
            expect(markInboxRead).not.toHaveBeenCalled()

            await screen.unmount()
            listOf([general('g1'), conversation('t1', { unseen: true })])
            await open('t1')
            expect(markInboxRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, ['t1'])
        })

        it('reads the list again once back from the conversation opened on top, read or marked there', async () => {
            listOf([general('g1'), conversation('t1', { unseen: true })])
            await open('general')
            expect(mockReload).not.toHaveBeenCalled()
            await act(async () => mockFocusEffects.forEach(comeBack => comeBack()))
            expect(mockReload).toHaveBeenCalledTimes(1)
        })

        it('says why when the hub refuses', async () => {
            const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
            jest.mocked(markConversationUnread).mockRejectedValueOnce(new Error('No connection'))
            listOf([general('g1'), conversation('t1')])
            await open('general')
            await markUnread('t1')
            expect(alert).toHaveBeenCalledWith('Could not mark as unread', 'No connection')
            expect(mockThreads.feed.setUnseen).not.toHaveBeenCalled()
        })

        it('reads what finishes in the one on screen again, once the hub refused its mark', async () => {
            jest.spyOn(Alert, 'alert').mockImplementation(() => {})
            jest.mocked(markConversationUnread).mockRejectedValueOnce(new Error('No connection'))
            listOf([general('g1'), conversation('t1')])
            await open('t1')
            await markUnread('t1')
            await listSays([general('g1'), conversation('t1', { unseen: true })])
            expect(markInboxRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, ['t1'])
        })
    })

    it('names a new thread by its first send, in the route, the open chats and the list', async () => {
        listOf([general('g1')])
        await open(null)
        expect(pane().initialSessionId).toBeNull()
        expect(header().conversation).toEqual({ kind: 'thread', title: null, loading: false })
        await act(async () => pane().onSessionCreated('t9'))
        expect(router.setParams).toHaveBeenCalledWith({ id: 't9' })
        expect(mockOpenChats.select).toHaveBeenCalledWith('t9')
        expect(mockReload).toHaveBeenCalled()
        expect(mockOpenChats.options).toEqual({ openedOn: 't9', activeId: 't9' })
        await act(async () => mockList.set({ ...mockList.state, conversations: [general('g1'), conversation('t9', { title: 'Refunds' })] }))
        expect(header().conversation).toEqual({ kind: 'thread', title: 'Refunds', loading: false })
    })

    it('keeps the pane of a General born from its first send, and its run', async () => {
        await open('general')
        await act(async () => pane().onSessionCreated('g9'))
        expect(mockReload).toHaveBeenCalled()
        await act(async () => mockList.set({ ...mockList.state, conversations: [general('g9')] }))
        expect(mockPane.mounts).toEqual([null])
    })

    it('empties the pane of a General born here when it is reset on another device', async () => {
        await open('general')
        await act(async () => pane().onSessionCreated('g9'))
        await act(async () => mockList.set({ ...mockList.state, conversations: [general('g9')] }))
        await act(async () => mockList.set({ ...mockList.state, conversations: [] }))
        expect(mockPane.mounts).toEqual([null, null])
    })

    it('opens the pane again on a General born on another device', async () => {
        await open('general')
        await act(async () => mockList.set({ ...mockList.state, conversations: [general('g2')] }))
        expect(mockPane.mounts).toEqual([null, 'g2'])
    })

    it('offers the conversation picked on another device over General, and opens it', async () => {
        mockOpenChats.resume = { sessionId: 't3', title: 'Quotes', deviceKind: 'computer', changedAt: '2026-12-01T10:00:00Z' }
        listOf([general('g1'), conversation('t3')])
        await open('general')
        await fireEvent.press(screen.getByTestId('resume-pill'))
        expect(mockOpenChats.settle).toHaveBeenCalled()
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/chat/[id]', params: { id: 't3', to: AGENT } })
    })

    it('offers nothing over a thread', async () => {
        mockOpenChats.resume = { sessionId: 't3', title: 'Quotes', deviceKind: 'computer', changedAt: '2026-12-01T10:00:00Z' }
        listOf([general('g1'), conversation('t1')])
        await open('t1')
        expect(screen.queryByTestId('resume-pill')).toBeNull()
    })
})

describe('the Chief of Staff’s chat', () => {
    function hubSays(state: { surface: string; greet?: boolean; name?: string }) {
        jest.mocked(fetchForemanState).mockResolvedValue({ phase: 'done', firstName: 'Ada', ...state } as never)
    }

    async function open(sessionId: string | null) {
        await render(<ForemanChat sessionId={sessionId} />)
        await settle()
    }

    beforeEach(() => {
        jest.mocked(fetchForemanEngineFiles).mockResolvedValue(true)
        hubSays({ surface: 'engine' })
    })

    it('waits on a skeleton until the hub says where the Chief of Staff runs', async () => {
        jest.mocked(fetchForemanState).mockReturnValue(new Promise(() => {}))
        await open('general')
        expect(screen.queryByTestId('conversation-pane')).toBeNull()
        expect(screen.getByLabelText('Loading the conversation')).toBeTruthy()
    })

    it('opens General on the engine, as a coworker’s', async () => {
        listOf([general('g1')])
        await open('general')
        expect(pane().initialSessionId).toBe('g1')
        expect(pane().threadFeed).toBe(mockThreads.feed)
        expect(pane().canAttach).toBe(true)
        expect(pane().initialMessage).toBeUndefined()
        expect(pane().webUrl).toBe(`${WEB}${hubPath(mobilePages.webApp, {})}`)
        expect(mockThreads.agentId).toBe(FOREMAN_AGENT_ID)
        expect(mockOpenChats.agentId).toBe(FOREMAN_AGENT_ID)
        expect(jest.mocked(useAgentModels)).toHaveBeenLastCalledWith(FOREMAN_AGENT_ID)
        expect(header().conversation).toEqual({ kind: 'general' })
        expect(header().onBack).toBe(mockChatBack)
        expect(header().threads).toEqual({ waiting: 0 })
        expect(mockPanel.props).toMatchObject({ agentId: FOREMAN_AGENT_ID, name: 'Chief of Staff', currentId: null })
        await act(async () => header().onOpenDetails!())
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/coworker/[id]', params: { id: FOREMAN_AGENT_ID, name: 'Chief of Staff', from: 'chat' } })
    })

    it('hands the pane the version of the conversation, once the hub sent the list on this visit', async () => {
        listOf([general('g1')])
        await open('general')
        expect(pane().updatedAt).toBe('2026-12-01T10:00:00Z')
        listOf([general('g1')], { fresh: false })
        await open('general')
        expect(pane().updatedAt).toBeNull()
    })

    it('opens General from the older `last` links', async () => {
        listOf([general('g1')])
        await open('last')
        expect(pane().initialSessionId).toBe('g1')
        expect(header().conversation).toEqual({ kind: 'general' })
    })

    it('waits on a skeleton while nothing says which General to open', async () => {
        listOf([], { loaded: false })
        await open('general')
        expect(screen.queryByTestId('conversation-pane')).toBeNull()
        expect(screen.getByLabelText('Loading the conversation')).toBeTruthy()
    })

    it('opens a thread with its actions, back to its General', async () => {
        listOf([general('g1'), conversation('t1', { title: 'Hiring plan', status: 'working' })])
        await open('t1')
        expect(pane().initialSessionId).toBe('t1')
        expect(pane().threadFeed).toBeUndefined()
        expect(header().conversation).toEqual({ kind: 'thread', title: 'Hiring plan', loading: false })
        expect(header().running).toBe(true)
        await act(async () => header().onBack!())
        expect(router.replace).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'general', returning: '1' } })
        await act(async () => pane().onOpenThread!('t2'))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/chat/[id]', params: { id: 't2' } })
    })

    it('marks an unread thread read once it is on screen', async () => {
        listOf([general('g1'), conversation('t1', { unseen: true })])
        await open('t1')
        expect(markInboxRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, ['t1'])
    })

    it('sends what the search asked once, in a General it keeps when the list names it', async () => {
        setPendingAsk('Find my invoices')
        await open('general')
        expect(pane().initialMessage).toBe('Find my invoices')
        await act(async () => mockList.set({ ...mockList.state, conversations: [general('g2')] }))
        expect(mockPane.mounts).toEqual([null])
    })

    it('asks for the first words the onboarding left owed, once General is known to be empty', async () => {
        hubSays({ surface: 'engine', greet: true })
        await open('general')
        expect(pane().initialMessage).toBe(FOREMAN_KICKOFF_MARKER)
    })

    it('does not greet into a General that already exists', async () => {
        hubSays({ surface: 'engine', greet: true })
        listOf([general('g1')])
        await open('general')
        expect(pane().initialMessage).toBeUndefined()
    })

    it('names a new thread by its first send', async () => {
        listOf([general('g1')])
        await open(null)
        await act(async () => pane().onSessionCreated('t9'))
        expect(router.setParams).toHaveBeenCalledWith({ id: 't9' })
        expect(mockOpenChats.select).toHaveBeenCalledWith('t9')
        expect(mockReload).toHaveBeenCalled()
    })

    it('keeps attachments off where the machine would refuse them', async () => {
        jest.mocked(fetchForemanEngineFiles).mockResolvedValue(false)
        listOf([general('g1')])
        await open('general')
        expect(pane().canAttach).toBe(false)
    })

    it('sends a workspace still in its onboarding to the web, with no conversations', async () => {
        listOf([general('g1'), conversation('t1')])
        hubSays({ surface: 'onboarding' })
        await open('t1')
        expect(screen.queryByTestId('conversation-pane')).toBeNull()
        expect(screen.getByText('Rerun is setting up your workspace')).toBeTruthy()
        expect(header().onOpenDetails).toBeUndefined()
        expect(header().threads).toBeUndefined()
        expect(jest.mocked(useAgentModels)).toHaveBeenLastCalledWith(null)
    })

    it('says a workspace has no machine', async () => {
        hubSays({ surface: 'none' })
        await open('general')
        expect(screen.getByText('Rerun is not running')).toBeTruthy()
    })

    it('says the hub could not be reached, and asks again on Retry', async () => {
        jest.mocked(fetchForemanState).mockRejectedValue(new Error('offline'))
        await open('general')
        expect(screen.getByText('We could not reach Rerun')).toBeTruthy()
        hubSays({ surface: 'engine' })
        await fireEvent.press(screen.getByText('Retry'))
        await settle()
        expect(fetchForemanState).toHaveBeenCalledTimes(2)
        expect(screen.getByTestId('conversation-pane')).toBeTruthy()
    })

    it('stays on what the last visit found when the hub cannot be reached', async () => {
        mockForemanKept.value = { surface: 'engine' }
        listOf([general('g1')])
        jest.mocked(fetchForemanState).mockRejectedValue(new Error('offline'))
        await open('general')
        expect(screen.getByTestId('conversation-pane')).toBeTruthy()
        expect(screen.queryByText('We could not reach Rerun')).toBeNull()
    })
})
