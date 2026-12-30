import { FOREMAN_AGENT_ID, type Conversation } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { HomeConversations } from '@/components/home/HomeConversations'
import type { WorkspaceConversationList } from '@/data/useWorkspaceConversations'

const NAMES: Record<string, string> = { scout: 'Scout', writer: 'Writer', [FOREMAN_AGENT_ID]: 'Chief of Staff' }

const conversation = (id: string, agentId: string, more: Partial<Conversation> = {}): Conversation => ({ id, agentId, engineSessionId: id, title: `About ${id}`, status: 'idle', source: 'dashboard', updatedAt: new Date().toISOString(), originAgentName: null, ...more })

const listOf = (...conversations: Conversation[]): WorkspaceConversationList => ({ state: 'ready', conversations, loadingOlder: false, reload: jest.fn(), loadOlder: jest.fn() })

const drawn = (list: WorkspaceConversationList, more: Partial<Parameters<typeof HomeConversations>[0]> = {}) => <HomeConversations list={list} nameOf={id => NAMES[id]} isOpen={() => false} onOpen={() => {}} asleep={false} {...more} />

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
        expect(screen.getAllByRole('button').map(row => row.props.accessibilityState.selected)).toEqual([false, true])
    })

    it('tells an empty list from one that could not be read', async () => {
        await render(drawn(listOf()))
        expect(screen.getByText('No conversations yet.')).toBeTruthy()
        const reload = jest.fn()
        await screen.rerender(drawn({ state: 'error', reload, loadOlder: jest.fn() }))
        await fireEvent.press(screen.getByText('Retry'))
        expect(reload).toHaveBeenCalled()
    })
})
