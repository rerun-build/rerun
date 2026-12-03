import { act, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

import { confirmModelChange, CONFIRMATION_MS, useModelConfirmation } from './model-confirmation'

function ComposerChip({ agentId }: { agentId: string }) {
    const { shown, key } = useModelConfirmation(agentId, 'Default for Ava')
    return <Text testID="composer">{`${shown} ${key}`}</Text>
}

const read = () => screen.getByTestId('composer').props.children as string

describe('the confirmation of a saved model', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('shows on the composer chip, then leaves after its time', async () => {
        await render(<ComposerChip agentId="ava-1" />)
        await act(async () => confirmModelChange('ava-1'))
        expect(read()).toBe('true 1')
        await act(async () => jest.advanceTimersByTime(CONFIRMATION_MS))
        expect(read()).toBe('false 1')
    })

    it('restarts on a second pick instead of stacking one, and ignores other coworkers', async () => {
        await render(<ComposerChip agentId="ava-3" />)
        await act(async () => confirmModelChange('ava-3'))
        await act(async () => jest.advanceTimersByTime(CONFIRMATION_MS - 500))
        await act(async () => confirmModelChange('ava-3'))
        await act(async () => jest.advanceTimersByTime(1000))
        expect(read()).toBe('true 2')
        await act(async () => confirmModelChange('someone-else'))
        expect(read()).toBe('true 2')
    })

    it('does not replay a change saved before the chat opened', async () => {
        await act(async () => confirmModelChange('ava-4'))
        await render(<ComposerChip agentId="ava-4" />)
        expect(read()).toBe('false 0')
    })
})
