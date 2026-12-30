import { FOREMAN_AGENT_ID, type InboxItem } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import { Alert } from 'react-native'

import { mentionRowOf, systemRowOf, type InboxRowItem } from './inbox'
import { InboxSheet } from './InboxSheet'

const mockInbox = { state: 'ready' as const, items: [] as InboxRowItem[], running: 0, fresh: true, markRead: jest.fn(), reload: jest.fn() }

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }))
jest.mock('@/data/InboxProvider', () => ({ useInbox: () => mockInbox }))
jest.mock('@/components/home/HomeSkeleton', () => ({ HomeSkeleton: () => null }))
jest.mock('@/components/ui/GlassStatus', () => ({ GlassStatus: () => null }))
jest.mock('@/components/ui/GlassButton', () => {
    const { Text } = jest.requireActual('react-native')
    return { GlassButton: ({ label, disabled }: { label: string; disabled?: boolean }) => <Text>{`${label}${disabled ? ' (disabled)' : ''}`}</Text>, GLASS_BUTTON_SIZE: 44 }
})
jest.mock('@/components/ui/NativeMenu', () => jest.requireActual('@/test/native-menu').openNativeMenu())
jest.mock('@/components/inbox/ChiefOfStaffCard', () => {
    const { Text } = jest.requireActual('react-native')
    return { ChiefOfStaffCard: ({ recap, onOpen }: { recap: InboxRowItem; onOpen: (recap: InboxRowItem) => void }) => <Text onPress={() => onOpen(recap)}>{`card ${recap.title}`}</Text> }
})
jest.mock('@/components/inbox/SystemMessageRow', () => {
    const { Text } = jest.requireActual('react-native')
    return { SystemMessageRow: ({ item, onAct, onMarkRead }: { item: InboxRowItem; onAct: (item: InboxRowItem) => void; onMarkRead: (item: InboxRowItem) => void }) => (
        <>
            <Text onPress={() => onAct(item)}>{`act ${item.id}`}</Text>
            <Text onPress={() => onMarkRead(item)}>{`dismiss ${item.id}`}</Text>
        </>
    ) }
})
jest.mock('@/components/inbox/InboxRow', () => {
    const { Text } = jest.requireActual('react-native')
    return {
        InboxRow: ({ item, onOpen, onHold, onSettled, onMarkRead }: { item: InboxRowItem; onOpen: (item: InboxRowItem) => void; onHold: (item: InboxRowItem, held: boolean) => void; onSettled: (item: InboxRowItem) => void; onMarkRead: (item: InboxRowItem) => void }) => (
            <>
                <Text onPress={() => onMarkRead(item)}>{`swipe ${item.id}`}</Text>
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
const systemRow = systemRowOf({ id: 'n-2', title: 'Shipped', message: 'It is there.', action: { label: 'Open AI providers', destination: 'ai_providers', url: null }, createdAt: '2026-12-30T10:00:00Z' })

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

    it('leaves a held message of the Chief of Staff waiting when its card opens the conversation', async () => {
        const heldRecap = { ...recap, held: true as const }
        mockInbox.items = [heldRecap]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('card Your morning'))
        expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'cos-1' } })
        expect(mockInbox.markRead).not.toHaveBeenCalled()
        expect(screen.getByText('card Your morning')).toBeTruthy()
    })
})

// RER-1773: a row and the whole list can be put aside without an answer, the requests only after a confirmation.
describe('Mark as read and Clear all on the phone', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})

    // As the inbox does: the rows it is told to mark leave its list at once.
    const hidesOnRead = (items: InboxRowItem[]) => {
        mockInbox.items = mockInbox.items.filter(item => !items.includes(item))
    }

    beforeEach(() => {
        jest.clearAllMocks()
        mockInbox.fresh = true
        mockInbox.markRead.mockImplementation(hidesOnRead)
    })

    afterAll(() => mockInbox.markRead.mockReset())

    it('puts a row aside from its swipe, and folds it away at once', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('swipe approval'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([approval])
        await screen.rerender(<InboxSheet />)
        expect(screen.queryByText('row approval')).toBeNull()
        expect(screen.getByText('row error')).toBeTruthy()
    })

    it('keeps the row when the inbox does not take it away, as after a write the hub refused', async () => {
        mockInbox.markRead.mockImplementation(() => {})
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('swipe approval'))
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('row approval')).toBeTruthy()
    })

    it('lets go of a row being answered once it is put aside', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('send approval'))
        await fireEvent.press(screen.getByText('swipe approval'))
        await screen.rerender(<InboxSheet />)
        expect(screen.queryByText('row approval')).toBeNull()
    })

    it('marks what only informs, the request stays', async () => {
        mockInbox.items = [approval, error, mention, done]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('Mark 2 notifications as read'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([error, mention])
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('row approval')).toBeTruthy()
        expect(screen.queryByText('row error')).toBeNull()
    })

    it('clears every row only once confirmed', async () => {
        mockInbox.items = [approval, error]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('Clear all, including 1 request'))
        expect(mockInbox.markRead).not.toHaveBeenCalled()
        const [title, message, buttons] = alert.mock.calls[0]
        expect(title).toBe('Clear all notifications?')
        expect(message).toContain('1 waiting request leaves the inbox without an answer')
        await act(async () => buttons?.find(button => button.style === 'destructive')?.onPress?.())
        expect(mockInbox.markRead).toHaveBeenCalledWith([approval, error])
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('All settled')).toBeTruthy()
    })

    it('has nothing to mark when only requests are left', async () => {
        mockInbox.items = [approval]
        await render(<InboxSheet />)
        expect(screen.getByRole('menuitem', { name: 'No notification to mark' })).toBeDisabled()
        expect(screen.getByText('Clear all, including 1 request')).toBeTruthy()
    })

    it('offers no clear all without a request', async () => {
        mockInbox.items = [error]
        await render(<InboxSheet />)
        expect(screen.getByText('Mark 1 notification as read')).toBeTruthy()
        expect(screen.queryByText(/Clear all/)).toBeNull()
    })

    it('is off on an empty list and on the copy kept from the last visit', async () => {
        mockInbox.items = [done]
        await render(<InboxSheet />)
        expect(screen.getByText('Mark notifications as read (disabled)')).toBeTruthy()

        mockInbox.items = [error]
        mockInbox.fresh = false
        await screen.rerender(<InboxSheet />)
        expect(screen.getByText('Mark notifications as read (disabled)')).toBeTruthy()
    })

    it('closes a message of the team with its button, which opens the screen it is about', async () => {
        mockInbox.items = [systemRow, approval]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('act system:n-2'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([systemRow])
        expect(router.back).toHaveBeenCalled()
        expect(router.push).toHaveBeenCalledWith('/providers')
    })

    it('puts a message of the team aside without opening anything', async () => {
        mockInbox.items = [systemRow]
        await render(<InboxSheet />)
        await fireEvent.press(screen.getByText('dismiss system:n-2'))
        expect(mockInbox.markRead).toHaveBeenCalledWith([systemRow])
        expect(router.push).not.toHaveBeenCalled()
    })
})
