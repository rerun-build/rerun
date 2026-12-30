import { act, renderHook } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

import { useWelcomeStage } from './useWelcomeStage'

const mockRead = jest.fn<Promise<boolean>, [unknown]>()
const mockAuth = { session: { access_token: 'token' }, me: { workspace: { id: 7 } } }

jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => mockAuth }))
jest.mock('@/data/machine-transition', () => ({ useMachineWelcome: () => null, readMachineHealth: (caller: unknown) => mockRead(caller) }))

let moveTo: (state: AppStateStatus) => void = () => {}

beforeEach(() => {
    jest.useFakeTimers()
    mockRead.mockReset()
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        moveTo = listener as (state: AppStateStatus) => void
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
    })
})

afterEach(() => jest.useRealTimers())

describe('useWelcomeStage', () => {
    it('reads the machine as the app opens, until one read lands', async () => {
        mockRead.mockResolvedValueOnce(false).mockResolvedValue(true)
        await renderHook(() => useWelcomeStage())
        expect(mockRead).toHaveBeenCalledTimes(1)
        expect(mockRead).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 })
        await act(async () => jest.advanceTimersByTimeAsync(4_000))
        expect(mockRead).toHaveBeenCalledTimes(2)
        await act(async () => jest.advanceTimersByTimeAsync(60_000))
        expect(mockRead).toHaveBeenCalledTimes(2)
    })

    it('reads it again when the app comes back in front', async () => {
        mockRead.mockResolvedValue(true)
        await renderHook(() => useWelcomeStage())
        await act(async () => moveTo('background'))
        expect(mockRead).toHaveBeenCalledTimes(1)
        await act(async () => moveTo('active'))
        expect(mockRead).toHaveBeenCalledTimes(2)
    })
})
