import { setBestEffortReporter } from '@rerun/contracts'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { Appearance, AppState, type AppStateStatus } from 'react-native'

import { applyAppearance, loadAppearance, parseAppearance, useAppearanceLoaded, useAppearancePreference } from '@/theme/appearance'

jest.mock('expo-secure-store', () => {
    const store = new Map<string, string>()
    const keychain = { locked: false }
    return {
        AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
        store,
        keychain,
        getItemAsync: jest.fn(async (key: string) => {
            if (keychain.locked) throw new Error('The keychain is not accessible: errSecInteractionNotAllowed')
            return store.get(key) ?? null
        }),
        setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    }
})

const { store, keychain } = SecureStore as unknown as { store: Map<string, string>; keychain: { locked: boolean } }
const setItemAsync = SecureStore.setItemAsync as jest.Mock
const AFTER_FIRST_UNLOCK = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

let appStateListeners: ((state: AppStateStatus) => void)[] = []

function setAppState(state: AppStateStatus) {
    Object.defineProperty(AppState, 'currentState', { value: state, configurable: true })
}

describe('appearance', () => {
    let setColorScheme: jest.SpyInstance

    afterEach(() => setBestEffortReporter(null))

    beforeEach(() => {
        store.clear()
        keychain.locked = false
        setItemAsync.mockClear()
        setAppState('active')
        appStateListeners = []
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListeners.push(listener as (state: AppStateStatus) => void)
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
        setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {})
        setColorScheme.mockClear()
    })

    it('falls back to the system theme for anything it does not know', () => {
        expect(parseAppearance(null)).toBe('system')
        expect(parseAppearance('sepia')).toBe('system')
        expect(parseAppearance('dark')).toBe('dark')
    })

    it('hands the system theme back to iOS instead of pinning one', () => {
        applyAppearance('system')
        expect(setColorScheme).toHaveBeenLastCalledWith('unspecified')
        applyAppearance('light')
        expect(setColorScheme).toHaveBeenLastCalledWith('light')
    })

    it('applies the stored choice on launch', async () => {
        store.set('rerun.appearance', 'dark')
        expect(await loadAppearance()).toBe('dark')
        expect(setColorScheme).toHaveBeenLastCalledWith('dark')
    })

    it('keeps the choice readable after the first unlock, so a launch on a locked phone reads it', async () => {
        const { result } = await renderHook(() => useAppearancePreference())
        await act(async () => result.current[1]('light'))
        expect(setItemAsync).toHaveBeenLastCalledWith('rerun.appearance', 'light', AFTER_FIRST_UNLOCK)
    })

    it('shows the choice on every screen that reads it, and reports one it could not save', async () => {
        const reporter = jest.fn()
        setBestEffortReporter(reporter)
        const refused = new Error('The keychain is full')
        setItemAsync.mockRejectedValueOnce(refused)
        const [settings, other] = [await renderHook(() => useAppearancePreference()), await renderHook(() => useAppearancePreference())]
        await act(async () => settings.result.current[1]('dark'))
        expect([settings.result.current[0], other.result.current[0]]).toEqual(['dark', 'dark'])
        expect(reporter).toHaveBeenCalledWith(refused, 'mobile.appearance.save', undefined)
    })

    it('rewrites a choice an older build saved, so the next locked launch reads it too', async () => {
        store.set('rerun.appearance', 'light')
        await loadAppearance()
        expect(setItemAsync).toHaveBeenCalledWith('rerun.appearance', 'light', AFTER_FIRST_UNLOCK)
    })

    // RER-1343: iOS launches the app in the background right after an automatic update, phone locked.
    it('keeps the light theme chosen on a phone in dark mode through a locked background launch', async () => {
        store.set('rerun.appearance', 'light')
        keychain.locked = true
        setAppState('background')
        const reporter = jest.fn()
        setBestEffortReporter(reporter)

        const { result } = await renderHook(() => useAppearanceLoaded())
        await act(async () => {})
        expect(result.current).toBe(false)
        expect(setColorScheme).not.toHaveBeenCalled()
        expect(reporter).not.toHaveBeenCalled()

        keychain.locked = false
        setAppState('active')
        await act(async () => appStateListeners.forEach(listener => listener('active')))
        await waitFor(() => expect(result.current).toBe(true))
        expect(setColorScheme).toHaveBeenLastCalledWith('light')
    })

    it('follows the system when the choice cannot be read with the app in front', async () => {
        store.set('rerun.appearance', 'light')
        keychain.locked = true
        const reporter = jest.fn()
        setBestEffortReporter(reporter)

        const { result } = await renderHook(() => useAppearanceLoaded())
        await waitFor(() => expect(result.current).toBe(true))
        expect(setColorScheme).toHaveBeenLastCalledWith('unspecified')
        expect(reporter).toHaveBeenCalledWith(expect.any(Error), 'mobile.appearance.read', undefined)
    })
})
