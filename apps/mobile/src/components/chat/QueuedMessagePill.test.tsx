import type { QueuedMessage } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { QueuedMessagePill } from '@/components/chat/QueuedMessagePill'

const line = (id: string): QueuedMessage => ({ id, text: `Message ${id}`, createdAt: 0, behindRunId: 'run-1' })
const three = [line('a'), line('b'), line('c')]

function renderPill(items: QueuedMessage[], onMove = jest.fn(), editingId: string | null = null) {
    return render(
        <GestureHandlerRootView>
            <QueuedMessagePill items={items} busy pending={false} onSendNow={() => {}} onRemove={() => {}} onMove={onMove} onClear={() => {}} editingId={editingId} onEdit={() => {}} />
        </GestureHandlerRootView>
    )
}

const rows = () => screen.getAllByHintText('Hold, then drag to reorder')
const actionsOf = (row: ReturnType<typeof rows>[number]) => (row.props.accessibilityActions as { name: string }[]).map(action => action.name)

describe('QueuedMessagePill', () => {
    it('moves a line up with the action a screen reader offers, onto the place of the one above', async () => {
        const onMove = jest.fn()
        await renderPill(three, onMove)
        fireEvent(rows()[2]!, 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } })
        expect(onMove).toHaveBeenCalledWith('c', 'b')
    })

    it('moves a line down onto the place of the one below', async () => {
        const onMove = jest.fn()
        await renderPill(three, onMove)
        fireEvent(rows()[0]!, 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } })
        expect(onMove).toHaveBeenCalledWith('a', 'b')
    })

    it('offers no move past either end', async () => {
        await renderPill(three)
        expect(rows().map(actionsOf)).toEqual([['moveDown'], ['moveUp', 'moveDown'], ['moveUp']])
    })

    it('keeps a single message as one line, with nothing to reorder', async () => {
        await renderPill([line('a')])
        expect(screen.queryAllByHintText('Hold, then drag to reorder')).toHaveLength(0)
    })

    it('leaves the line being rewritten to the composer, offers no other edit, and says the queue waits for it', async () => {
        await renderPill(three, undefined, 'a')
        expect(screen.queryAllByLabelText('Edit queued message')).toHaveLength(0)
        expect(screen.getAllByLabelText('Remove queued message')).toHaveLength(2)
        expect(screen.getByText('Waits for your edit')).toBeTruthy()
    })

    it('offers no edit on a voice message', async () => {
        await renderPill([{ ...line('a'), text: 'hello\n\n<voice src="voice/a.webm" ms="1000" peaks="09">' }])
        expect(screen.queryByLabelText('Edit queued message')).toBeNull()
    })
})
