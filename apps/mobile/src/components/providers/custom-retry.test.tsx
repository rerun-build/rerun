import { fireEvent, render, screen } from '@testing-library/react-native'

import { CustomRetrySettings } from './CustomRetrySettings'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const DEFAULTS = { attempts: null, delaySeconds: null, later: false }

describe('the attempts of a custom endpoint (RER-1514)', () => {
    it('saves both numbers together once they are in bounds', async () => {
        const onPatch = jest.fn(async () => {})
        await render(<CustomRetrySettings retry={DEFAULTS} readOnly={false} onPatch={onPatch} />)

        await fireEvent.changeText(screen.getByTestId('field-retry-attempts'), '20')
        expect(screen.queryByText('Save')).toBeNull()

        await fireEvent.changeText(screen.getByTestId('field-retry-attempts'), '10')
        await fireEvent.changeText(screen.getByTestId('field-retry-delay'), '30')
        await fireEvent.press(screen.getByText('Save'))

        expect(onPatch).toHaveBeenCalledWith({ retryAttempts: 10, retryDelaySeconds: 30 })
    })

    it('clears a field back to its default', async () => {
        const onPatch = jest.fn(async () => {})
        await render(<CustomRetrySettings retry={{ ...DEFAULTS, attempts: 10 }} readOnly={false} onPatch={onPatch} />)

        await fireEvent.changeText(screen.getByTestId('field-retry-attempts'), '')
        await fireEvent.press(screen.getByText('Save'))

        expect(onPatch).toHaveBeenCalledWith({ retryAttempts: null, retryDelaySeconds: null })
    })

    it('turns the later run on at once', async () => {
        const onPatch = jest.fn(async () => {})
        await render(<CustomRetrySettings retry={DEFAULTS} readOnly={false} onPatch={onPatch} />)

        await fireEvent(screen.getByTestId('retry-later'), 'valueChange', true)

        expect(onPatch).toHaveBeenCalledWith({ retryLater: true })
    })
})
