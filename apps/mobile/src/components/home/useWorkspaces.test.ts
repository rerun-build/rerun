import type { WorkspaceSummary } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

import { clearLocalCache } from '@/data/local-cache'

import { useWorkspaces } from './WorkspaceMenu'

const mockFetchWorkspaces = jest.fn<Promise<WorkspaceSummary[]>, []>()
let mockCurrentId = 7

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/api/account', () => ({ fetchWorkspaces: () => mockFetchWorkspaces() }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't', user: { id: 'u1' } }, me: { workspace: { id: mockCurrentId } } }) }))

const workspace = (id: number): WorkspaceSummary => ({ id, name: `W${id}`, iconUrl: null, plan: 'pro', subscribed: true })

let foreground: (state: AppStateStatus) => void = () => {}

beforeEach(() => {
    clearLocalCache()
    mockFetchWorkspaces.mockReset()
    mockCurrentId = 7
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
        foreground = listener as (state: AppStateStatus) => void
        return { remove: () => {} }
    })
})

afterEach(() => jest.restoreAllMocks())

describe('useWorkspaces', () => {
    it('reads the list again when the app comes back to the foreground', async () => {
        mockFetchWorkspaces.mockResolvedValue([workspace(7)])
        const { result } = await renderHook(() => useWorkspaces())
        await act(async () => {})
        expect(result.current.map(item => item.id)).toEqual([7])

        mockFetchWorkspaces.mockResolvedValue([workspace(7), workspace(42)])
        await act(async () => foreground('active'))
        expect(result.current.map(item => item.id)).toEqual([7, 42])
    })

    it('reads it again when the phone moves to a workspace it does not hold yet', async () => {
        mockFetchWorkspaces.mockResolvedValue([workspace(7)])
        const { result, rerender } = await renderHook(() => useWorkspaces())
        await act(async () => {})
        expect(mockFetchWorkspaces).toHaveBeenCalledTimes(1)

        mockFetchWorkspaces.mockResolvedValue([workspace(7), workspace(42)])
        mockCurrentId = 42
        await rerender({})
        await act(async () => {})
        expect(mockFetchWorkspaces).toHaveBeenCalledTimes(2)
        expect(result.current.map(item => item.id)).toEqual([7, 42])
    })
})
