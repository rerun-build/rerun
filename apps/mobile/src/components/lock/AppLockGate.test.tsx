import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, Text, type AppStateStatus } from 'react-native'

import type { AppLock, UnlockResult } from '@/lib/app-lock'

import { AppLockGate } from './AppLockGate'

const mockLock: { current: AppLock } = { current: { on: true, delay: 300 } }
const mockAuthenticate = jest.fn<Promise<UnlockResult>, [string, string]>()
const mockLaunched = { locked: true }
const mockAuthenticating = { current: false }

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }))
jest.mock('@/lib/app-lock', () => ({
    ...jest.requireActual('@/lib/app-lock'),
    useAppLock: () => mockLock.current,
    useAppLockAvailable: () => true,
    useBiometry: () => 'face',
    authenticate: (prompt: string, cancel: string) => mockAuthenticate(prompt, cancel),
    locksAtLaunch: (lock: AppLock) => mockLaunched.locked && lock.on,
    isAuthenticating: () => mockAuthenticating.current,
}))
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, Polyline: Shape, Mask: Shape }
})

let appStateListeners: ((state: AppStateStatus) => void)[] = []
const moveTo = (state: AppStateStatus) => act(async () => appStateListeners.forEach(listener => listener(state)))

beforeEach(() => {
    mockLock.current = { on: true, delay: 300 }
    mockAuthenticate.mockReset()
    mockLaunched.locked = true
    mockAuthenticating.current = false
    appStateListeners = []
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        appStateListeners.push(listener as (state: AppStateStatus) => void)
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
    })
})

describe('AppLockGate', () => {
    it('opens locked and asks for Face ID at once', async () => {
        mockAuthenticate.mockResolvedValue('unlocked')
        await render(<AppLockGate onSignOut={() => {}} />)
        expect(mockAuthenticate).toHaveBeenCalledTimes(1)
        expect(screen.queryByText('Rerun is locked')).toBeNull()
    })

    it('offers another try after a failure, and signing out once Face ID is blocked', async () => {
        mockAuthenticate.mockResolvedValueOnce('failed').mockResolvedValueOnce('lockout')
        const signOut = jest.fn()
        await render(<AppLockGate onSignOut={signOut} />)
        expect(screen.getByText('Face ID did not recognize you. Try again.')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Try Face ID again'))
        await fireEvent.press(screen.getByText('Sign out'))
        expect(signOut).toHaveBeenCalledTimes(1)
    })

    it('draws what covers the app only once it is unlocked, never over the lock', async () => {
        mockAuthenticate.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('unlocked')
        await render(
            <AppLockGate onSignOut={() => {}}>
                <Text>Welcome back</Text>
            </AppLockGate>
        )
        expect(screen.getByText('Rerun is locked')).toBeTruthy()
        expect(screen.queryByText('Welcome back')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Unlock with Face ID'))
        expect(screen.getByText('Welcome back')).toBeTruthy()
        await moveTo('inactive')
        expect(screen.queryByText('Welcome back')).toBeNull()
    })

    it('locks again only once the app stayed away longer than the delay', async () => {
        mockAuthenticate.mockResolvedValue('unlocked')
        const now = jest.spyOn(Date, 'now')
        await render(<AppLockGate onSignOut={() => {}} />)
        mockAuthenticate.mockClear()

        now.mockReturnValue(1_000_000)
        await moveTo('background')
        now.mockReturnValue(1_000_000 + 60_000)
        await moveTo('active')
        expect(mockAuthenticate).not.toHaveBeenCalled()

        now.mockReturnValue(2_000_000)
        await moveTo('background')
        now.mockReturnValue(2_000_000 + 300_000)
        await moveTo('active')
        expect(mockAuthenticate).toHaveBeenCalledTimes(1)
        now.mockRestore()
    })

    it('offers to sign out on a phone that has no screen lock left', async () => {
        mockAuthenticate.mockResolvedValue('refused')
        const signOut = jest.fn()
        await render(<AppLockGate onSignOut={signOut} />)
        expect(screen.getByText('Your phone has no screen lock.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Sign out'))
        expect(signOut).toHaveBeenCalledTimes(1)
    })

    it('asks again on coming back to a locked app, launched in the background or left while locked', async () => {
        Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true })
        mockAuthenticate.mockResolvedValue('cancelled')
        await render(<AppLockGate onSignOut={() => {}} />)
        expect(mockAuthenticate).not.toHaveBeenCalled()
        await moveTo('active')
        expect(mockAuthenticate).toHaveBeenCalledTimes(1)

        await moveTo('inactive')
        await moveTo('active')
        expect(mockAuthenticate).toHaveBeenCalledTimes(1)

        await moveTo('background')
        await moveTo('active')
        expect(mockAuthenticate).toHaveBeenCalledTimes(2)
    })

    it('does not lock again when the unlock itself sent the app to the background', async () => {
        mockLaunched.locked = false
        mockLock.current = { on: true, delay: 0 }
        await render(<AppLockGate onSignOut={() => {}} />)
        mockAuthenticating.current = true
        await moveTo('background')
        mockAuthenticating.current = false
        await moveTo('active')
        expect(mockAuthenticate).not.toHaveBeenCalled()
        expect(screen.queryByText('Rerun is locked')).toBeNull()
    })

    it('hides the app in the switcher while the lock is on, and does nothing while it is off', async () => {
        mockLaunched.locked = false
        mockLock.current = { on: false, delay: 0 }
        const { rerender } = await render(<AppLockGate onSignOut={() => {}} />)
        await moveTo('inactive')
        expect(screen.toJSON()).toBeNull()

        mockLock.current = { on: true, delay: 0 }
        await rerender(<AppLockGate onSignOut={() => {}} />)
        expect(screen.toJSON()).not.toBeNull()
        expect(screen.queryByText('Rerun is locked')).toBeNull()
    })
})
