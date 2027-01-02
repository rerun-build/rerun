// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { IsoAgent } from '@/lib/board/types'
import type { WorkspaceConversationRow } from '@/lib/chat/workspace-conversations'
import { useBoardStore } from '@/stores/board.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'

const unseen = vi.hoisted(() => ({ runs: [] as { session_id: string }[] }))
const actions = vi.hoisted(() => ({ setConversationPinAction: vi.fn(), archiveConversationAction: vi.fn(), restoreConversationAction: vi.fn(), deleteConversationAction: vi.fn(), conversationsDeletableAction: vi.fn(async () => true), renameSessionAction: vi.fn() }))
const machine = vi.hoisted(() => ({ away: null as string | null }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@/app/api/_actions/session.actions', () => actions)
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'ada' }, workspace: { id: 7 } }) }))
vi.mock('@/components/foreman/useForemanVisible', () => ({ useForemanVisible: () => true }))
vi.mock('@/components/machine/useMachineTransition', () => ({ useMachineAway: () => machine.away }))
vi.mock('@/hooks/useForemanName', () => ({ useForemanName: () => ({ named: 'no', name: '' }) }))
vi.mock('@/hooks/useForemanRowId', () => ({ useForemanRowId: () => 'chief' }))
vi.mock('@/hooks/useUnseenGroups', () => ({ useCountedUnseenRuns: () => unseen.runs }))
vi.mock('@/lib/notifications/open-inbox-item', () => ({ showForemanConversation: vi.fn() }))
vi.mock('@/components/foreman/Orb', () => ({ Orb: () => null }))
vi.mock('@/components/workspace-view/ForemanTile', () => ({ ForemanTile: ({ lit }: { lit: boolean }) => createElement('div', { 'data-tile': lit ? 'lit' : 'off' }) }))

const { ConversationsList } = await import('./ConversationsList')
const { toast } = await import('sonner')

const LIST = useWorkspaceConversationsStore.getState()
const agent = (id: string, name: string): IsoAgent => ({ id, name, handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId: 7, spaceId: 's1', disabledAt: null, disabledReason: null })

const today = (hour: number) => new Date(new Date().setHours(0, hour, 0, 0)).toISOString()
const lastYear = '2025-03-05T10:00:00.000Z'
const row = (id: string, agentId: string, updatedAt: string, more: Partial<WorkspaceConversationRow> = {}): [string, WorkspaceConversationRow] => [
    id,
    { id, agent_id: agentId, engine_session_id: id, title: id, status: 'idle', source: 'dashboard', kind: 'thread', last_message: null, last_message_from: null, last_message_author_id: null, archived_at: null, created_at: updatedAt, updated_at: updatedAt, ...more },
]

let container: HTMLDivElement
let root: Root

const render = (routines = false) => act(async () => root.render(createElement(ConversationsList, { routines })))
const rows = () => [...container.querySelectorAll('li button:not([aria-haspopup])')].map(button => button.textContent)
const faces = () => [...container.querySelectorAll('ul[aria-label="Pinned"] button')].map(button => button.textContent)
const menuOf = async (title: string) => {
    await act(async () => rowOf(title).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}
const choose = async (title: string, item: string) => {
    const entry = (await menuOf(title)).find(element => element.textContent === item)!
    await act(async () => entry.click())
}
const rowOf = (title: string) => [...container.querySelectorAll<HTMLButtonElement>('li button:not([aria-haspopup])')].find(button => button.textContent?.includes(title))!

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    MotionGlobalConfig.skipAnimations = true
    unseen.runs = []
    vi.clearAllMocks()
    Element.prototype.scrollIntoView = vi.fn()
    machine.away = null
    useBoardStore.setState({ agents: [agent('scout', 'Scout'), agent('writer', 'Writer')] })
    useUnseenRunsStore.setState({ viewing: {} })
    useWorkspaceConversationsStore.setState({ ...LIST, open: vi.fn(), close: vi.fn(), reload: vi.fn(async () => {}), readMissing: vi.fn(async () => {}) }, true)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('ConversationsList', () => {
    it('groups the conversations by day and says whose each one is', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Old quote', 'writer', lastYear), row('New leads', 'scout', today(2)), row('Weekly plan', 'chief', today(1))]) })
        await render()
        expect([...container.querySelectorAll('section')].map(section => section.querySelectorAll('li').length)).toEqual([2, 1])
        expect(rows()).toEqual([expect.stringMatching(/New leads.*Scout/), expect.stringMatching(/Weekly plan.*Chief of Staff/), expect.stringMatching(/Old quote.*Writer/)])
    })

    it('keeps the runs of routines out, but for one that waits or was not opened yet', async () => {
        unseen.runs = [{ session_id: 'Unseen run' }]
        useWorkspaceConversationsStore.setState({
            rows: new Map([row('Seen run', 'scout', today(3), { source: 'schedule' }), row('Unseen run', 'scout', today(2), { source: 'trigger' }), row('Asking run', 'scout', today(1), { source: 'schedule', status: 'awaiting_question' })]),
        })
        await render()
        expect(rows()).toEqual([expect.stringContaining('Unseen run'), expect.stringContaining('Asking run')])
        await render(true)
        expect(rows()).toHaveLength(3)
    })

    it('keeps the run just opened until another conversation takes its place', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Read run', 'scout', today(2), { source: 'schedule' }), row('New leads', 'scout', today(1))]) })
        useUnseenRunsStore.setState({ viewing: { 'Read run': 1 } })
        await render()
        expect(rowOf('Read run').getAttribute('aria-current')).toBe('true')
        await act(async () => useUnseenRunsStore.setState({ viewing: { 'New leads': 1 } }))
        expect(rowOf('New leads').getAttribute('aria-current')).toBe('true')
        await act(async () => root.render(createElement(ConversationsList, { key: 'reopened', routines: false })))
        expect(rows()).toEqual([expect.stringContaining('New leads')])
    })

    it('says nothing is under way while the machine is away, and still lists the run that waits', async () => {
        machine.away = 'updating'
        useWorkspaceConversationsStore.setState({ rows: new Map([row('New leads', 'scout', today(2), { status: 'working' }), row('Asking run', 'scout', today(1), { source: 'schedule', status: 'awaiting_question' })]) })
        await render()
        expect(rows()).toEqual([expect.stringContaining('New leads'), expect.stringContaining('Asking run')])
        expect(container.textContent).not.toMatch(/Working|Your turn/)
        machine.away = null
        await render()
        expect(rows()).toEqual([expect.stringContaining('Working'), expect.stringContaining('Your turn')])
    })

    it('tells an empty list from one that could not be read', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map() })
        await render()
        expect(container.querySelector('[role="alert"]')).toBeNull()
        expect(container.textContent).not.toBe('')
        await act(async () => useWorkspaceConversationsStore.setState({ rows: null, failed: true }))
        const alert = container.querySelector('[role="alert"]')!
        expect(alert.textContent).toContain("Couldn't load")
        await act(async () => alert.querySelector('button')!.click())
        expect(useWorkspaceConversationsStore.getState().reload).toHaveBeenCalledTimes(1)
    })

    it('lights the open thread of the Chief of Staff rather than its tile', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Weekly plan', 'chief', today(1))]) })
        await render()
        expect(container.querySelector('[data-tile]')?.getAttribute('data-tile')).toBe('lit')
        await act(async () => useUnseenRunsStore.setState({ viewing: { 'Weekly plan': 1 } }))
        expect(container.querySelector('[data-tile]')?.getAttribute('data-tile')).toBe('off')
        expect(rowOf('Weekly plan').getAttribute('aria-current')).toBe('true')
    })

    it('opens a conversation on its coworker’s chat', async () => {
        const focusAgentOnBoard = vi.fn()
        const setPendingOpenSession = vi.fn()
        useBoardStore.setState({ focusAgentOnBoard, setPendingOpenSession })
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Old quote', 'writer', today(1))]) })
        await render()
        await act(async () => rowOf('Old quote').click())
        expect(focusAgentOnBoard).toHaveBeenCalledWith('writer', 'chat')
        expect(setPendingOpenSession).toHaveBeenCalledWith({ agentId: 'writer', sessionId: 'Old quote', runId: null, title: 'Old quote' })
    })

    it('puts what is pinned first, a routine’s run included, in the order it was pinned', async () => {
        useWorkspaceConversationsStore.setState({
            rows: new Map([row('Old quote', 'writer', lastYear), row('Seen run', 'scout', today(3), { source: 'schedule' }), row('New leads', 'scout', today(2)), row('Scout general', 'scout', today(1), { kind: 'general', last_message: 'Done' })]),
            pins: ['general:scout', 'Old quote', 'archived-elsewhere', 'Seen run'],
        })
        await render()
        expect(faces()).toEqual(['Scout', 'Old quote', 'Seen run'])
        expect([...container.querySelectorAll('section li')]).toHaveLength(1)
    })

    it('pins from the right click, a General by its coworker', async () => {
        actions.setConversationPinAction.mockImplementation(async ({ pin }: { pin: string }) => ({ ok: true, pins: [pin] }))
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Scout general', 'scout', today(1), { kind: 'general', last_message: 'All sent' })]), pins: [], scope: { workspaceId: 7, userId: 'ada', routines: false, coworkerIds: ['scout'], foreman: null } })
        await render()
        await choose('All sent', 'Pin to top')
        expect(actions.setConversationPinAction).toHaveBeenCalledWith({ pin: 'general:scout', pinned: true })
        expect(faces()).toEqual(['Scout'])
    })

    it('never offers to archive nor delete a General, and stops a conversation at work first', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Scout general', 'scout', today(2), { kind: 'general', last_message: 'All sent' })]) })
        await render()
        const offered = (await menuOf('All sent')).map(item => item.textContent)
        expect(offered).not.toContain('Archive')
        expect(offered).not.toContain('Delete')
        await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
        await act(async () => useWorkspaceConversationsStore.setState({ rows: new Map([row('New leads', 'scout', today(1), { status: 'working' })]) }))
        expect((await menuOf('New leads')).map(item => item.textContent)).toContain('Stop and archive')
    })

    it('takes an archived conversation out at once, and brings it back when the hub refuses', async () => {
        let answer!: (result: unknown) => void
        actions.archiveConversationAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        useWorkspaceConversationsStore.setState({ rows: new Map([row('New leads', 'scout', today(1))]) })
        await render()
        await choose('New leads', 'Archive')
        expect(rows()).toEqual([])
        await act(async () => answer({ ok: false, error: 'no', code: 'generic' }))
        expect(rows()).toEqual([expect.stringContaining('New leads')])
        expect(toast.error).toHaveBeenCalledTimes(1)
    })

    it('deletes a conversation once confirmed, and brings it back when the hub refuses', async () => {
        const confirm = () => act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(button => button.textContent === 'Delete')!.click())
        let answer!: (result: unknown) => void
        actions.deleteConversationAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        useWorkspaceConversationsStore.setState({ rows: new Map([row('New leads', 'scout', today(1))]) })
        await render()
        await choose('New leads', 'Delete')
        expect(actions.deleteConversationAction).not.toHaveBeenCalled()
        await confirm()
        expect(actions.deleteConversationAction).toHaveBeenCalledExactlyOnceWith('New leads')
        expect(rows()).toEqual([])
        await act(async () => answer({ ok: false, error: 'no', code: 'generic' }))
        expect(rows()).toEqual([expect.stringContaining('New leads')])
        actions.deleteConversationAction.mockResolvedValueOnce({ ok: true })
        await choose('New leads', 'Delete')
        await confirm()
        expect(rows()).toEqual([])
    })

    it('scrolls to the conversation a tab opened, and stays put while it moves in the list', async () => {
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Old quote', 'writer', lastYear), row('New leads', 'scout', today(1))]) })
        await render()
        expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
        await act(async () => useUnseenRunsStore.setState({ viewing: { 'Old quote': 1 } }))
        await vi.waitFor(() => expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([rowOf('Old quote'), rowOf('Old quote')]))
        await act(async () => useWorkspaceConversationsStore.setState({ rows: new Map([row('Old quote', 'writer', today(2)), row('New leads', 'scout', today(1))]) }))
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2)
    })

    it('shows it again when a page read later lands above it', async () => {
        const old = row('Old quote', 'writer', '2024-03-05T10:00:00.000Z')
        useUnseenRunsStore.setState({ viewing: { 'Old quote': 1 } })
        useWorkspaceConversationsStore.setState({ before: lastYear, rows: new Map([old, row('New leads', 'scout', today(1))]) })
        await render()
        await vi.waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2))
        await act(async () => useWorkspaceConversationsStore.setState({ before: null, rows: new Map([old, row('Between', 'scout', lastYear), row('New leads', 'scout', today(1))]) }))
        await vi.waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(4))
    })

    it('keeps the lit row in sight when a card takes room under the list, unless the person scrolled away from it', async () => {
        const resized: (() => void)[] = []
        vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resized.push(callback) } observe() {} unobserve() {} disconnect() {} })
        useUnseenRunsStore.setState({ viewing: { 'Old quote': 1 } })
        useWorkspaceConversationsStore.setState({ rows: new Map([row('Old quote', 'writer', lastYear), row('New leads', 'scout', today(1))]) })
        let height = 800
        vi.spyOn(container, 'clientHeight', 'get').mockImplementation(() => height)
        vi.spyOn(container, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 288, height))
        await render()
        await vi.waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2))
        const resizeTo = (next: number) => {
            height = next
            for (const callback of resized) callback()
        }
        const lit = vi.spyOn(rowOf('Old quote'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 710, 288, 58))
        resizeTo(620)
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(3)
        resizeTo(800)
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(3)
        lit.mockReturnValue(new DOMRect(0, 1400, 288, 58))
        resizeTo(620)
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(3)
        vi.unstubAllGlobals()
    })
})
