import { setBestEffortReporter } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'

import { storedChoice } from './stored-choice'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }))

const getItemAsync = SecureStore.getItemAsync as jest.Mock
const parse = (stored: string | null) => (stored === 'b' ? 'b' : 'a')

describe('storedChoice', () => {
    afterEach(() => setBestEffortReporter(null))

    it('reads the phone once, whoever asks', async () => {
        getItemAsync.mockResolvedValue('b')
        const choice = storedChoice('test.key', parse)
        expect(await Promise.all([choice.load(), choice.load()])).toEqual(['b', 'b'])
        expect(getItemAsync).toHaveBeenCalledTimes(1)
    })

    it('answers the default when the phone cannot be read, and reports it', async () => {
        const reporter = jest.fn()
        setBestEffortReporter(reporter)
        const locked = new Error('The keychain is not accessible')
        getItemAsync.mockRejectedValue(locked)
        expect(await storedChoice('test.key', parse).load()).toBe('a')
        expect(reporter).toHaveBeenCalledWith(locked, 'mobile.test.key.read', undefined)
    })
})
