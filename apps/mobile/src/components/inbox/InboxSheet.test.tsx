import { FOREMAN_AGENT_ID, type InboxItem } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'

import { mentionRowOf, type InboxRowItem } from './inbox'
import { InboxSheet } from './InboxSheet'

const mockInbox = { state: 'ready' as const, items: [] as InboxRowItem[], running: 0, fresh: true, markRead: jest.fn(), reload: jest.fn() }

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }))
jest.mock('@/data/InboxProvider', () => ({ useInbox: () => mockInbox }))
jest.mock('@/components/home/HomeSkeleton', () => ({ HomeSkeleton: () => null }))
jest.mock('@/components/ui/GlassStatus', () => ({ GlassStatus: () => null }))
jest.mock('@/components/ui/GlassButton', () => {
    const { Text } = jest.requireActual('react-native')
    return { GlassButton: ({ label }: { label: string }) => <Text>{label}</Text> }
})
jest.mock('@/components/inbox/ChiefOfStaffCard', () => {
    const { Text } = jest.requireActual('react-native')
    return { ChiefOfStaffCard: ({ recap, onOpen }: { recap: InboxRowItem; onOpen: (recap: InboxRowItem) => void }) => <Text onPress={() => onOpen(recap)}>{`card ${recap.title}`}</Text> }
})
jest.mock('@/components/inbox/InboxRow', () => {
    const { Text } = jest.requireActual('react-native')
    return {
        InboxRow: ({ item, onOpen, onHold, onSettled }: { item: InboxRowItem; onOpen: (item: InboxRowItem) => void; onHold: (item: InboxRowItem, held: boolean) => void; onSettled: (item: InboxRowItem) => void }) => (
            <>
                <Text onPress={() => onOpen(item)}>{`row ${item.id}`}</Text>
                <Text onPress={() => onHold(item, true)}>{`send ${item.id}`}</Text>
                <Text onPress={() => onHold(item, false)}>{`fail ${item.id}`}</Text>
                <Text onPress={() => onSettled(item)}>{`answer ${item.id}`}</Text>
            </>
        ),
    }
})

const item = (id: string, patch: Partial<InboxItem>): InboxItem => ({ id, sessionId: id, sessionIds: [id], agentId: 'a1', agentName: 'Scout', status: 'done', title: id, message: null, updatedAt: '2026-11-19T09:00:00Z', count: 1, ...patch })
const approval = item('approval', { status: 'awaiting_approval', updatedAt: '2026-11-19T10:00:00Z' })
const error = item('error', { status: 'error' })
const done = item('done', { count: 3 })
const headsUp = item('heads-up', { status: 'awaiting_ack' })
const recap = item('recap', { agentId: FOREMAN_AGENT_ID, status: 'awaiting_ack', title: 'Your morning', sessionId: 'cos-1' })
const mention = mentionRowOf({ id: 'n-1', conversationId: 's9', agentId: 'a1', agentName: 'Closer', authorName: 'Alice Martin', authorAvatarUrl: null, boxName: 'Sales', message: '@bruno look', messageId: 'engine-42', createdAt: '2026-11-19T08:00:00Z' })

describe('Needs you on the phone', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockInbox.items = []
    })

    it('lists only what blocks on you, newest first, in one list', async () => {
        mockInbox.items = [done, error, headsUp, approval, mention]
        await render(<InboxSheet />)
        expect(screen.getByText('Needs you')).toBeTruthy()
        expect(screen.getAllByText(/^row /).map(row => row.props.children)).toEqual(['row approval', 'row error', 'row mention:n-1'])
    })

    it('reads « All settled » once nothing waits', async () => {
        mockInbox.items = [done, headsUp]
        await render(<InboxSheet />)
        expect(screen.getByText('All settled')).toBeTruthy()
        expect(screen.queryByText(/^row /)).toBeNull()
    })

    it('marks a mention read as it opens it, and leaves a request waiting', async () => {
        mockInbox.items = [approval, mention]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('row mention:n-1'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([mention])
        expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 's9', to: 'a1', message: 'engine-42' } })

        await fireEvent.press(screen.getByText('row approval'))
        expect(mockInbox.markRead).toHaveBeenCalledTimes(1)
    })

    it('folds away a row answered from the list and reads the inbox again', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('answer approval'))
        expect(screen.queryByText('row approval')).toBeNull()
        expect(screen.getByText('row error')).toBeTruthy()
        expect(mockInbox.reload).toHaveBeenCalled()
    })

    it('brings a row answered from the list back when its conversation asks again', async () => {
        mockInbox.items = [approval]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('answer approval'))
        expect(screen.queryByText('row approval')).toBeNull()

        mockInbox.items = [{ ...approval, updatedAt: '2099-01-01T00:00:00Z' }]
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('row approval')).toBeTruthy()
    })

    it('keeps a row being answered until its receipt is read, though the next read already left it out', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('send approval'))
        mockInbox.items = [error]
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('row approval')).toBeTruthy()

        await fireEvent.press(screen.getByText('answer approval'))
        expect(screen.queryByText('row approval')).toBeNull()
    })

    it('lets a row go with the list again when its answer did not go', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('send approval'))
        await fireEvent.press(screen.getByText('fail approval'))
        mockInbox.items = [error]
        await screen.rerender(<InboxSheet />)
        expect(screen.queryByText('row approval')).toBeNull()
    })

    it('pins the Chief of Staff\'s card on top, without « All settled » under it', async () => {
        mockInbox.items = [recap, done]
        await render(<InboxSheet />)
        expect(screen.getByText('card Your morning')).toBeTruthy()
        expect(screen.queryByText('All settled')).toBeNull()
    })

    it('opens the Chief of Staff\'s conversation from its card and marks the heads-up read', async () => {
        mockInbox.items = [recap, approval]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('card Your morning'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([recap])
        expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'cos-1' } })
        expect(screen.queryByText('card Your morning')).toBeNull()
    })
})
