// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InboxPeek } from '@/hooks/useInboxPeek'
import type { InboxItem } from '@/hooks/useInboxItems'
import type { AnnouncedNotification } from '@/lib/notifications/announcement'

const state = vi.hoisted(() => ({
    items: [] as InboxItem[],
    arrivals: [] as AnnouncedNotification[],
    peekPendingRequestAction: vi.fn(),
    openInboxItem: vi.fn(),
    card: null as null | { peek: InboxPeek; onClose: () => void; onBusyChange?: (busy: boolean) => void },
    markInboxItemRead: vi.fn(),
    markInboxItemsRead: vi.fn(),
    keepOpen: false as boolean | undefined,
    menu: null as null | { items: InboxItem[]; onMarkRead: (items: InboxItem[]) => void; onClearAll: (items: InboxItem[]) => void; onBusyChange: (busy: boolean) => void },
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@rerun/ui/primitives', () => ({ Button: ({ children }: { children: ReactNode }) => children }))
vi.mock('@rerun/ui/inbox', async () => {
    const { createElement: h } = await import('react')
    return {
        InboxSurface: ({ items, onOpenItem, onMarkRead, headerAction, keepOpen, detail, announcement, onAnnouncementClick }: { items: InboxItem[]; onOpenItem: (item: InboxItem) => void; onMarkRead?: (item: InboxItem) => void; headerAction?: ReactNode; keepOpen?: boolean; detail: ReactNode; announcement: { item: { id: string } } | null; onAnnouncementClick: () => void }) => {
            state.keepOpen = keepOpen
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
vi.mock('@/components/notifications/InboxRowDecision', () => ({ InboxRowDecision: () => null }))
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
vi.mock('@/app/api/_actions/session.actions', () => ({ peekPendingRequestAction: state.peekPendingRequestAction }))
vi.mock('@/app/api/_actions/foreman-conversation.actions', () => ({ peekForemanPendingRequestAction: vi.fn() }))
vi.mock('@/app/api/_actions/skill-proposal.actions', () => ({ decideSkillProposalAction: vi.fn() }))
vi.mock('@/lib/chat/send-session-message', () => ({ sendSessionMessage: vi.fn(), sendForemanThreadMessage: vi.fn() }))
vi.mock('@/hooks/useAgentModel', () => ({ readAgentModel: () => ({}), readModelPick: () => ({}) }))

const { WorkspaceInbox } = await import('./WorkspaceInbox')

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
})
