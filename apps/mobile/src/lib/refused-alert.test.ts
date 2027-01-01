import { Alert } from 'react-native'

import { translatorFor } from '@/i18n/translator'
import { alertRefused } from '@/lib/refused-alert'

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)

beforeEach(() => alert.mockClear())

describe('alertRefused', () => {
    it('says what the hub answered', () => {
        alertRefused('Could not rename', new Error('This name is taken'))
        expect(alert).toHaveBeenCalledWith('Could not rename', 'This name is taken')
    })

    it('asks to try again when what failed says nothing', () => {
        alertRefused('Could not rename', 'offline')
        expect(alert).toHaveBeenCalledWith('Could not rename', translatorFor('mobileCommon')('errors.tryAgainShortly'))
    })

    it('carries its own buttons', () => {
        const buttons = [{ text: 'Close' }]
        alertRefused('Could not read', new Error('Gone'), buttons)
        expect(alert).toHaveBeenCalledWith('Could not read', 'Gone', buttons)
    })
})
