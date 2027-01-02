import { FOREMAN_AGENT_ID, type Conversation } from '@rerun/contracts'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { archiveConversation, deleteConversation, markConversationUnread } from '@/api/chat'
import { HomeConversations } from '@/components/home/HomeConversations'
import type { WorkspaceConversationList } from '@/data/useWorkspaceConversations'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/NativeMenu', () => jest.requireActual('@/test/native-menu').openNativeMenu())
jest.mock('@/api/chat', () => ({ archiveConversation: jest.fn(async () => {}), deleteConversation: jest.fn(async () => {}), markConversationUnread: jest.fn(async () => {}) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

const NAMES: Record<string, string> = { scout: 'Scout', writer: 'Writer', [FOREMAN_AGENT_ID]: 'Chief of Staff' }

const conversation = (id: string, agentId: string, more: Partial<Conversation> = {}): Conversation => ({ id, agentId, engineSessionId: id, title: `About ${id}`, status: 'idle', source: 'dashboard', updatedAt: new Date().toISOString(), originAgentName: null, ...more })

const listOf = (...conversations: Conversation[]) => ({ state: 'ready', conversations, pins: [] as string[] | null, loadingOlder: false, reload: jest.fn(), loadOlder: jest.fn(), setPinned: jest.fn(async () => {}) }) satisfies WorkspaceConversationList

const drawn = (list: WorkspaceConversationList, more: Partial<Parameters<typeof HomeConversations>[0]> = {}) => <HomeConversations list={list} nameOf={id => NAMES[id]} isOpen={() => false} onOpen={() => {}} onGone={() => {}} asleep={false} {...more} />

function selectedRow(title: string): boolean {
    let node = screen.getByText(title).parent
    while (node && node.props.accessibilityState?.selected === undefined) node = node.parent
    return node?.props.accessibilityState.selected
}

const menuOf = (label: string) => within(screen.getByTestId(`${label}-items`))
const itemsOf = (label: string) => menuOf(label).getAllByRole('menuitem').map(item => within(item).getByText(/./).props.children)

describe('HomeConversations', () => {
    it('lists the conversations by day, each with whose it is', async () => {
        await render(drawn(listOf(conversation('leads', 'scout'), conversation('plan', FOREMAN_AGENT_ID), conversation('quote', 'writer', { updatedAt: '2025-03-05T10:00:00.000Z' }))))
        expect(screen.getAllByRole('header')).toHaveLength(2)
        expect(screen.getByText('Today')).toBeTruthy()
        expect(screen.getAllByRole('button').map(row => row.props.accessibilityLabel)).toEqual(['About leads, Scout', 'About plan, Chief of Staff', 'About quote, Writer'])
    })

    it('names a General by the last thing said in it', async () => {
        await render(drawn(listOf(conversation('general', 'scout', { kind: 'general', title: 'General', lastMessage: { text: 'Sent 3 leads', mine: false } }))))
        expect(screen.getByText('Sent 3 leads')).toBeTruthy()
    })

    it('says which one waits for the person, and nothing once the machine is away', async () => {
        const list = listOf(conversation('ask', 'scout', { status: 'awaiting_question' }))
        await render(drawn(list))
        expect(screen.getByText('Your turn')).toBeTruthy()
        await screen.rerender(drawn(list, { asleep: true }))
        expect(screen.queryByText('Your turn')).toBeNull()
    })

    it('opens the conversation tapped, and lights the one open beside the list', async () => {
        const onOpen = jest.fn()
        const leads = conversation('leads', 'scout')
        await render(drawn(listOf(leads, conversation('quote', 'writer')), { onOpen, isOpen: ({ id }) => id === 'quote' }))
        await fireEvent.press(screen.getByLabelText('About leads, Scout'))
        expect(onOpen).toHaveBeenCalledWith(leads)
        expect(['About leads', 'About quote'].map(title => selectedRow(title))).toEqual([false, true])
    })

    it('tells an empty list from one that could not be read', async () => {
        await render(drawn(listOf()))
        expect(screen.getByText('No conversations yet.')).toBeTruthy()
        const reload = jest.fn()
        await screen.rerender(drawn({ state: 'error', reload, loadOlder: jest.fn(), setPinned: jest.fn() }))
        await fireEvent.press(screen.getByText('Retry'))
        expect(reload).toHaveBeenCalled()
    })

    it('draws the pinned ones first as faces, in the order they were pinned, General by its coworker', async () => {
        const list = { ...listOf(conversation('leads', 'scout'), conversation('quote', 'writer', { unseen: true }), conversation('talk', 'scout', { kind: 'general', lastMessage: { text: 'Sent 3 leads', mine: false } })), pins: ['quote', 'archived', 'general:scout'] }
        await render(drawn(list))
        expect(screen.getAllByRole('button').map(row => row.props.accessibilityLabel)).toEqual(['About quote, unread', 'Scout', 'About leads, Scout'])
        expect(itemsOf('Scout')).toEqual(['Unpin', 'Mark as unread'])
        await fireEvent.press(menuOf('Scout').getByText('Unpin'))
        expect(list.setPinned).toHaveBeenCalledWith('general:scout', false)
    })

    it('pins, marks unread and archives from a long press', async () => {
        const onGone = jest.fn()
        const leads = conversation('leads', 'scout')
        const list = listOf(leads)
        await render(drawn(list, { onGone }))
        expect(itemsOf('About leads, Scout')).toEqual(['Pin to top', 'Mark as unread', 'Archive', 'Delete'])
        const press = (item: string) => act(async () => void fireEvent.press(menuOf('About leads, Scout').getByText(item)))
        await press('Pin to top')
        expect(list.setPinned).toHaveBeenCalledWith('leads', true)
        await press('Mark as unread')
        expect(markConversationUnread).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'leads')
        await press('Archive')
        expect(archiveConversation).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'leads')
        expect(onGone).toHaveBeenCalledWith(leads)
        expect(list.reload).toHaveBeenCalledTimes(2)
    })

    it('deletes from a long press, once confirmed', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        const onGone = jest.fn()
        const leads = conversation('leads', 'scout')
        const list = listOf(leads)
        await render(drawn(list, { onGone }))
        await act(async () => void fireEvent.press(menuOf('About leads, Scout').getByText('Delete')))
        expect(alert).toHaveBeenCalledWith('Delete this conversation?', expect.any(String), expect.any(Array))
        expect(deleteConversation).not.toHaveBeenCalled()
        await act(async () => alert.mock.lastCall![2]!.find(button => button.style === 'destructive')!.onPress!())
        expect(deleteConversation).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'leads')
        expect(onGone).toHaveBeenCalledWith(leads)
        expect(list.reload).toHaveBeenCalledTimes(1)
    })

    it('says why a pin was refused, and offers none on a hub older than them', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        const list = listOf(conversation('leads', 'scout'))
        list.setPinned.mockRejectedValueOnce(new Error('You can pin up to 50 conversations.'))
        await render(drawn(list))
        await act(async () => void fireEvent.press(menuOf('About leads, Scout').getByText('Pin to top')))
        expect(alert).toHaveBeenCalledWith('Could not update the pin', 'You can pin up to 50 conversations.')
        await screen.rerender(drawn({ ...list, pins: null }))
        expect(itemsOf('About leads, Scout')).toEqual(['Mark as unread', 'Archive', 'Delete'])
    })
})
