import * as SecureStore from 'expo-secure-store'
import { AppState, type AppStateStatus } from 'react-native'

import { readWhenUnlocked } from './keychain-read'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }))

const getItem = SecureStore.getItemAsync as jest.Mock
let listeners: ((state: AppStateStatus) => void)[] = []

beforeEach(() => {
    getItem.mockReset()
    listeners = []
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        listeners.push(listener as (state: AppStateStatus) => void)
        return { remove: () => (listeners = listeners.filter(entry => entry !== listener)) } as unknown as ReturnType<typeof AppState.addEventListener>
    })
})

const setState = (state: AppStateStatus) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true })

describe('readWhenUnlocked', () => {
    it('waits for the front when a locked phone refuses the read in the background', async () => {
        setState('background')
        getItem.mockRejectedValueOnce(new Error('errSecInteractionNotAllowed')).mockResolvedValueOnce('{"on":true,"delay":300}')
        let read: string | null | undefined
        const reading = readWhenUnlocked('rerun.app-lock').then(value => (read = value))
        await Promise.resolve()
        await Promise.resolve()
        expect(read).toBeUndefined()

        listeners.forEach(listener => listener('inactive'))
        expect(getItem).toHaveBeenCalledTimes(1)
        listeners.forEach(listener => listener('active'))
        await reading
        expect(read).toBe('{"on":true,"delay":300}')
        expect(listeners).toHaveLength(0)
    })

    it('fails at once in the front, where the phone is unlocked', async () => {
        setState('active')
        getItem.mockRejectedValueOnce(new Error('broken'))
        await expect(readWhenUnlocked('rerun.app-lock')).rejects.toThrow('broken')
    })
})
