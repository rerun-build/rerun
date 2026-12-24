import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { MarkAllReadLine } from './MarkAllRead'

const confirmed = () => jest.mocked(Alert.alert).mock.calls[0][2]?.find(button => button.text === 'Mark all as read')

describe('marking everything as read', () => {
    beforeEach(() => jest.spyOn(Alert, 'alert').mockImplementation(() => {}))
    afterEach(() => jest.restoreAllMocks())

    it('says how many wait, and asks before setting them aside', async () => {
        const onConfirm = jest.fn(async () => {})
        await render(<MarkAllReadLine count={12} onConfirm={onConfirm} />)
        expect(screen.getByText('12 waiting')).toBeTruthy()
        await fireEvent.press(screen.getByRole('button', { name: 'Mark all as read' }))
        expect(onConfirm).not.toHaveBeenCalled()
        expect(jest.mocked(Alert.alert).mock.calls[0][0]).toBe('Mark everything as read?')
        await act(async () => confirmed()?.onPress?.())
        expect(onConfirm).toHaveBeenCalledTimes(1)
        expect(Alert.alert).toHaveBeenCalledTimes(1)
    })

    it('says so when the hub could not set them aside', async () => {
        await render(<MarkAllReadLine count={3} onConfirm={() => Promise.reject(new Error('Network request failed'))} />)
        await fireEvent.press(screen.getByRole('button', { name: 'Mark all as read' }))
        await act(async () => confirmed()?.onPress?.())
        expect(jest.mocked(Alert.alert).mock.calls[1]).toEqual(['Could not mark them as read', 'Network request failed'])
    })

    it('shows nothing once nothing waits', async () => {
        await render(<MarkAllReadLine count={0} onConfirm={async () => {}} />)
        expect(screen.queryByText('Mark all as read')).toBeNull()
    })
})
