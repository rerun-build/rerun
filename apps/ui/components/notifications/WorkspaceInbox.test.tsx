// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InboxPeek } from '@/hooks/useInboxPeek'
import type { InboxItem } from '@/hooks/useInboxItems'
import type { ChangelogEntryView } from '@/lib/changelog/feed.server'
import type { AnnouncedNotification } from '@/lib/notifications/announcement'
import type { SystemMessage } from '@rerun/contracts'

const state = vi.hoisted(() => ({
    items: [] as InboxItem[],
    arrivals: [] as AnnouncedNotification[],
    peekPendingRequestAction: vi.fn(),
    openInboxItem: vi.fn(),
    card: null as null | { peek: InboxPeek; onClose: () => void; onBusyChange?: (busy: boolean) => void },
    markInboxItemRead: vi.fn(),
    markInboxItemsRead: vi.fn(),
    keepOpen: false as boolean | undefined,
    detail: null as null | { onAct?: () => void; onDismiss: () => void; onBack: () => void; onClose: () => void },
    listOpen: false,
    actOnSystemMessage: vi.fn(),
    markSystemMessagesRead: vi.fn(async () => {}),
    menu: null as null | { items: InboxItem[]; onMarkRead: (items: InboxItem[]) => void; onClearAll: (items: InboxItem[]) => void; onBusyChange: (busy: boolean) => void },
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@rerun/ui/primitives', () => ({ Button: ({ children }: { children: ReactNode }) => children }))
vi.mock('@rerun/ui/inbox', async () => {
    const { createElement: h } = await import('react')
    return {
        InboxSurface: ({ items, onOpenItem, onMarkRead, headerAction, keepOpen, detail, announcement, onAnnouncementClick, open }: { open: boolean; items: InboxItem[]; onOpenItem: (item: InboxItem) => void; onMarkRead?: (item: InboxItem) => void; headerAction?: ReactNode; keepOpen?: boolean; detail: ReactNode; announcement: { item: { id: string } } | null; onAnnouncementClick: () => void }) => {
            state.keepOpen = keepOpen
            state.listOpen = open
            return h(
                'div',
                null,
                headerAction,
                items.map(item => h('button', { key: item.id, 'data-row': item.id, onClick: () => onOpenItem(item) })),
                items.map(item => h('button', { key: `read-${item.id}`, 'data-mark-read': item.id, onClick: () => onMarkRead?.(item) })),
                announcement && h('button', { 'data-announcement': announcement.item.id, onClick: onAnnouncementClick }),
                detail
            )
        },
    }
})
vi.mock('@/components/notifications/InboxPeekCard', () => ({
    InboxPeekCard: (props: { peek: InboxPeek; onClose: () => void; onBusyChange?: (busy: boolean) => void }) => {
        state.card = props
        return null
    },
}))
vi.mock('@/components/notifications/InboxMarkAllMenu', () => ({
    InboxMarkAllMenu: (props: NonNullable<typeof state.menu>) => {
        state.menu = props
        return null
    },
}))
vi.mock('@/components/notifications/InboxDetailCard', () => ({ InboxDetailCard: () => null }))
vi.mock('@/components/notifications/InboxQuickReply', () => ({ InboxQuickReply: () => null }))
vi.mock('@/components/notifications/InboxRowDecision', async () => ({ InboxRowDecision: () => null, ActOnSystemMessageContext: (await import('react')).createContext(() => {}) }))
vi.mock('@/components/notifications/SystemMessageDetail', () => ({
    SystemMessageDetail: (props: NonNullable<typeof state.detail> & { entry: { id: string } }) => {
        state.detail = props
        return `detail:${props.entry.id}`
    },
}))
vi.mock('@/lib/notifications/system-destination', () => ({ actOnSystemMessage: state.actOnSystemMessage }))
vi.mock('@/app/api/_actions/changelog.actions', () => ({ markChangelogSeenAction: vi.fn(async () => {}) }))
vi.mock('@/app/api/_actions/system-messages.actions', () => ({ markSystemMessagesReadAction: state.markSystemMessagesRead }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeature: () => false }))
vi.mock('@/hooks/useInboxItems', () => ({ useInboxItems: () => ({ items: state.items, sessions: [] }) }))
vi.mock('@/hooks/useQuickReplyPass', () => ({ hasQuickReply: () => false }))
vi.mock('@/hooks/useTabSignals', () => ({ useTabSignals: () => {} }))
vi.mock('@/lib/notifications/open-conversation', () => ({ openConversationFromNotification: vi.fn(), resolveSessionId: async () => null }))
vi.mock('@/lib/notifications/open-inbox-item', () => ({ markInboxItemRead: state.markInboxItemRead, markInboxItemsRead: state.markInboxItemsRead, openForemanConversation: vi.fn(), openInboxItem: state.openInboxItem, openMention: vi.fn() }))
vi.mock('@/lib/notifications/open-run-alert', () => ({ openRunAlert: vi.fn() }))
vi.mock('@/stores/board.store', () => {
    const board = { agents: [{ id: 'closer', name: 'Closer' }], hydrated: true, sessions: [] }
    return { useBoardStore: Object.assign((select: (s: typeof board) => unknown) => select(board), { getState: () => board }) }
})
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: (select: (s: { surface: string }) => unknown) => select({ surface: 'engine' }) }))
vi.mock('@/stores/notifications.store', () => ({ useNotificationsStore: Object.assign((select: (s: { arrivals: AnnouncedNotification[] }) => unknown) => select({ arrivals: state.arrivals }), { getState: () => ({ openNotifications: vi.fn() }) }) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: { getState: () => ({ openVault: vi.fn() }) } }))
vi.mock('@/app/api/_actions/session.actions', () => ({ peekPendingRequestAction: state.peekPendingRequestAction, peekPendingRequestsAction: vi.fn(async () => ({})) }))
vi.mock('@/app/api/_actions/foreman-conversation.actions', () => ({ peekForemanPendingRequestAction: vi.fn() }))
vi.mock('@/app/api/_actions/skill-proposal.actions', () => ({ decideSkillProposalAction: vi.fn() }))
vi.mock('@/lib/chat/send-session-message', () => ({ sendSessionMessage: vi.fn(), sendForemanThreadMessage: vi.fn() }))
vi.mock('@/hooks/useAgentModel', () => ({ readAgentModel: () => ({}), readModelPick: () => ({}) }))

const { WorkspaceInbox } = await import('./WorkspaceInbox')
const { useSystemMessagesStore } = await import('@/stores/system-messages.store')
const { useChangelogStore } = await import('@/stores/changelog.store')

const question = { pending: { kind: 'question', toolCallId: 'call-1', input: { questions: [{ question: 'Which plan?' }] } }, ask: 'Which plan?', before: null, proposal: null }
const answered = { pending: null, ask: '', before: null, proposal: null }

const row = (status: string, updatedAt: string): InboxItem => ({ id: 'session-1', agentId: 'closer', agentName: 'Closer', engineSessionId: 'engine-1', status, title: 'Pricing', message: null, updatedAt, reason: 'mine' }) as InboxItem

const mentionRow = (): InboxItem =>
    ({
        id: 'mention:m-1',
        agentId: 'closer',
        agentName: 'Closer',
        engineSessionId: 'engine-1',
        status: 'mentioned',
        title: 'Lena mentioned you',
        message: null,
        updatedAt: '2026-12-11T10:00:30.000Z',
        reason: 'mentioned',
        mention: { id: 'm-1', agentId: 'closer', engineSessionId: 'engine-1', message: 'Can you take this one?', createdAt: '2026-12-11T10:00:30.000Z', authorId: 'lena', authorName: 'Lena' },
    }) as InboxItem

const systemMessage: SystemMessage = { id: 'sys-1', title: 'Your request shipped', message: 'You can now do it.', action: { label: "See what's new", destination: 'whats_new', url: null }, createdAt: '2026-12-30T10:00:00.000Z' }

const news = { id: 'c-1', unread: false } as ChangelogEntryView

let container: HTMLDivElement
let root: Root

async function render() {
    await act(async () => root.render(createElement(WorkspaceInbox)))
}

const questionArrival: AnnouncedNotification = { id: 'n-1', agentId: 'closer', status: 'awaiting_question', headline: 'Which plan?', message: 'Which plan?', engineSessionId: 'engine-1', engineRunId: null, createdAt: '2026-12-11T10:00:00.000Z' }

// A row opens its conversation: the card that answers in place is the one an arrival opens.
async function openRequest() {
    state.arrivals = [questionArrival]
    await render()
    const button = container.querySelector<HTMLButtonElement>('[data-announcement="n-1"]')
    if (!button) throw new Error('no announcement on screen')
    await act(async () => button.click())
}

const shownRequest = () => (state.card?.peek.state === 'ready' ? (state.card.peek.peek.pending?.toolCallId ?? 'none') : state.card?.peek.state)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    root = createRoot(container)
    state.items = [row('awaiting_question', '2026-12-11T10:00:00.000Z')]
    state.arrivals = []
    state.card = null
    state.menu = null
    state.keepOpen = undefined
    state.detail = null
    useSystemMessagesStore.setState({ workspaceId: 1, userId: 'ada', messages: [], opened: null })
    useChangelogStore.setState({ entries: [news] })
    state.peekPendingRequestAction.mockResolvedValue(question)
})

afterEach(() => {
    act(() => root.unmount())
    vi.clearAllMocks()
})

describe('WorkspaceInbox', () => {
    it('opens the conversation from a row', async () => {
        await render()
        await act(async () => container.querySelector<HTMLButtonElement>('[data-row="session-1"]')!.click())
        expect(state.openInboxItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-1' }))
        expect(state.card).toBeNull()
    })

    it('puts a row aside from its own mark-as-read', async () => {
        await render()
        await act(async () => container.querySelector<HTMLButtonElement>('[data-mark-read="session-1"]')!.click())
        expect(state.markInboxItemRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-1' }))
        expect(state.openInboxItem).not.toHaveBeenCalled()
    })

    it('hands the menu what waits, and marks only what still informs once its status is read again', async () => {
        const error = { ...row('error', '2026-12-11T10:00:00.000Z'), id: 'session-2' }
        state.items = [row('awaiting_question', '2026-12-11T10:00:00.000Z'), error]
        await render()
        expect(state.menu!.items.map(item => item.id)).toEqual(['session-1', 'session-2'])
        act(() => state.menu!.onMarkRead([error]))
        const [marked, statuses] = state.markInboxItemsRead.mock.calls[0]
        expect(marked).toEqual([error])
        expect(statuses.has('error')).toBe(true)
        expect(statuses.has('awaiting_question')).toBe(false)
    })

    it('clears every row it is handed, the requests included', async () => {
        await render()
        act(() => state.menu!.onClearAll(state.items))
        expect(state.markInboxItemsRead).toHaveBeenCalledWith(state.items)
    })

    it('keeps the card open while the menu or its confirmation is up', async () => {
        await render()
        expect(state.keepOpen).toBe(false)
        await act(async () => state.menu!.onBusyChange(true))
        expect(state.keepOpen).toBe(true)
        await act(async () => state.menu!.onBusyChange(false))
        expect(state.keepOpen).toBe(false)
    })

    it('leaves finished runs and heads-ups out of the list', async () => {
        state.items = [row('awaiting_question', '2026-12-11T10:00:00.000Z'), { ...row('awaiting_ack', '2026-12-11T10:00:00.000Z'), id: 'session-2' }, { ...row('done', '2026-12-11T10:00:00.000Z'), id: 'done:task' }]
        await render()
        expect([...container.querySelectorAll('[data-row]')].map(node => node.getAttribute('data-row'))).toEqual(['session-1'])
    })

    it('reads the request again once it is answered in the chat', async () => {
        await render()
        await openRequest()
        expect(shownRequest()).toBe('call-1')

        state.peekPendingRequestAction.mockResolvedValue(answered)
        state.items = [row('working', '2026-12-11T10:01:00.000Z')]
        await render()
        expect(shownRequest()).toBe('none')
    })

    it('reads the request again once its row has left the list', async () => {
        await render()
        await openRequest()
        state.peekPendingRequestAction.mockResolvedValue(answered)
        state.items = []
        await render()
        expect(shownRequest()).toBe('none')
    })

    it('holds the read while the card sends its answer and shows its receipt', async () => {
        await render()
        await openRequest()
        await act(async () => state.card?.onBusyChange?.(true))
        state.peekPendingRequestAction.mockResolvedValue(answered)
        state.items = [row('working', '2026-12-11T10:01:00.000Z')]
        await render()
        expect(shownRequest()).toBe('call-1')

        await act(async () => state.card?.onBusyChange?.(false))
        expect(shownRequest()).toBe('none')
    })

    it('follows the request, not a mention left in the same conversation', async () => {
        state.items = [mentionRow(), row('awaiting_question', '2026-12-11T10:00:00.000Z')]
        await render()
        await openRequest()
        expect(shownRequest()).toBe('call-1')

        state.peekPendingRequestAction.mockResolvedValue(answered)
        state.items = [mentionRow(), row('working', '2026-12-11T10:01:00.000Z')]
        await render()
        expect(shownRequest()).toBe('none')
    })

    it('keeps the announcement of a question when a mention lands in its conversation', async () => {
        await render()
        state.arrivals = [questionArrival]
        await render()
        state.items = [mentionRow(), row('awaiting_question', '2026-12-11T10:00:00.000Z')]
        await render()
        expect(container.querySelector('[data-announcement="n-1"]')).not.toBeNull()
    })

    it('takes the announcement of a question away once it is answered elsewhere', async () => {
        await render()
        state.arrivals = [questionArrival]
        await render()
        expect(container.querySelector('[data-announcement="n-1"]')).not.toBeNull()

        state.items = [row('working', '2026-12-11T10:01:00.000Z')]
        await render()
        expect(container.querySelector('[data-announcement="n-1"]')).toBeNull()
    })

    it('keeps the announcement of a question whose row has not loaded yet', async () => {
        state.items = []
        await render()
        state.arrivals = [questionArrival]
        await render()
        await render()
        expect(container.querySelector('[data-announcement="n-1"]')).not.toBeNull()
    })

    it('shows a message of the team whole, and keeps it until its reader closes it', async () => {
        useSystemMessagesStore.setState({ messages: [systemMessage] })
        await render()
        await act(async () => useSystemMessagesStore.getState().open(systemMessage))
        expect(container.textContent).toContain('detail:sys-1')
        expect(state.markSystemMessagesRead).not.toHaveBeenCalled()

        await act(async () => state.detail!.onClose())
        expect(container.textContent).not.toContain('detail:sys-1')
        expect(useSystemMessagesStore.getState().messages).toEqual([systemMessage])
    })

    it('goes back to the list from a message', async () => {
        await render()
        await act(async () => useSystemMessagesStore.getState().open(systemMessage))
        await act(async () => state.detail!.onBack())
        expect(state.listOpen).toBe(true)
        expect(container.textContent).not.toContain('detail:sys-1')
    })

    it('reads a message once it is dismissed', async () => {
        useSystemMessagesStore.setState({ messages: [systemMessage] })
        await render()
        await act(async () => useSystemMessagesStore.getState().open(systemMessage))
        await act(async () => state.detail!.onDismiss())
        expect(state.markSystemMessagesRead).toHaveBeenCalledWith(['sys-1'])
        expect(useSystemMessagesStore.getState().messages).toEqual([])
    })

    it('closes the card as the button of a message opens its screen', async () => {
        await render()
        await act(async () => useSystemMessagesStore.getState().open(systemMessage))
        await act(async () => state.detail!.onAct!())
        expect(state.actOnSystemMessage).toHaveBeenCalledWith(systemMessage)
        expect(container.textContent).not.toContain('detail:sys-1')
    })

    it('has no button on a message whose screen it does not know', async () => {
        await render()
        await act(async () => useSystemMessagesStore.getState().open({ ...systemMessage, action: { label: 'Open', destination: 'moon', url: null } }))
        expect(state.detail!.onAct).toBeUndefined()
    })

    it('offers What’s new only once there are announcements to read', async () => {
        useChangelogStore.setState({ entries: [] })
        await render()
        await act(async () => useSystemMessagesStore.getState().open(systemMessage))
        expect(state.detail!.onAct).toBeUndefined()

        await act(async () => useChangelogStore.setState({ entries: [news] }))
        expect(state.detail!.onAct).toBeDefined()
    })

    it('opens an announced message rather than a conversation', async () => {
        await render()
        state.arrivals = [{ id: 'sys-1', agentId: null, status: 'system', headline: systemMessage.title, message: systemMessage.message, engineSessionId: null, engineRunId: null, createdAt: systemMessage.createdAt, system: systemMessage }]
        await render()
        await act(async () => container.querySelector<HTMLButtonElement>('[data-announcement="sys-1"]')!.click())
        expect(container.textContent).toContain('detail:sys-1')
    })
})
