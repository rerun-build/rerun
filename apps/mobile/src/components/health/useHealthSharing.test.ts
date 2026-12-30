import { HEALTH_KINDS, type HealthDataView, type HealthDay, type HealthKind, type HealthSharingState, type SetHealthSharing } from '@rerun/contracts'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'
import { forgetHub } from '@/data/hub-store'
import type { HealthGrants, HealthStatus } from '@/health/reader-types'

import { useHealthSharing } from './useHealthSharing'

const mockReader = {
    source: 'health-connect' as const,
    status: jest.fn<Promise<HealthStatus>, []>(),
    ask: jest.fn<Promise<HealthGrants>, [readonly HealthKind[]]>(),
    grants: jest.fn<Promise<HealthGrants>, []>(),
    readDays: jest.fn<Promise<HealthDay[]>, []>(),
    openSettings: jest.fn(),
    openStore: jest.fn(),
}
const mockApi = { fetch: jest.fn<Promise<HealthDataView>, []>(), share: jest.fn<Promise<HealthDataView>, [unknown, SetHealthSharing]>(), stop: jest.fn<Promise<HealthDataView>, []>() }
const mockKept = { keep: jest.fn(async () => {}), forget: jest.fn(async () => {}) }
const mockFollow = jest.fn(async () => {})
const mockSync = jest.fn(async () => null)

jest.mock('@/health/reader', () => ({ get healthReader() { return mockReader } }))
jest.mock('@/health/keep-synced', () => ({ followSharedHealth: () => mockFollow() }))
jest.mock('@/health/shared-here', () => ({ healthDeviceId: async () => 'this-phone', keepSharedHere: () => mockKept.keep(), forgetSharedHere: () => mockKept.forget() }))
jest.mock('@/health/sync', () => ({ healthKey: (id: number) => `health:${id}`, healthSyncSettled: async () => {}, syncHealth: () => mockSync() }))
jest.mock('@/api/health', () => ({ fetchHealthData: () => mockApi.fetch(), shareHealthData: (...args: [unknown, SetHealthSharing]) => mockApi.share(...args), stopSharingHealthData: () => mockApi.stop() }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't', user: { id: 'u1' } }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/auth/useCaller', () => {
    const caller = { accessToken: 't', workspaceId: 7 }
    return { useCaller: () => caller }
})

const NOBODY = { everyone: false, agentIds: [] }
const MAYA = { everyone: false, agentIds: ['maya'] }
const sharing = (over: Partial<HealthSharingState> = {}): HealthDataView => ({ available: true, sharing: { source: 'health-connect', deviceId: 'this-phone', kinds: ['steps', 'sleep'], access: MAYA, syncedAt: new Date(Date.now() - 4 * 60_000).toISOString(), ...over } })
const day = (over: Partial<HealthDay> = {}): HealthDay => ({ date: '2026-12-29', steps: null, sleep: null, heart: null, workouts: [], ...over })

async function mounted(view: HealthDataView, asked?: readonly HealthKind[]) {
    mockApi.fetch.mockResolvedValue(view)
    const hook = await renderHook(() => useHealthSharing(asked))
    await waitFor(() => expect(hook.result.current.offered).toBe(view.available))
    return hook.result
}

beforeEach(() => {
    jest.clearAllMocks()
    forgetHub()
    mockReader.status.mockResolvedValue('ready')
    mockReader.ask.mockResolvedValue({ allowed: ['steps', 'sleep', 'heart', 'workouts'], background: 'allowed' })
    mockReader.grants.mockResolvedValue({ allowed: ['steps', 'sleep', 'heart', 'workouts'], background: 'allowed' })
    mockReader.readDays.mockResolvedValue([day()])
    mockApi.share.mockImplementation(async (_caller, sent) => sharing({ kinds: sent.kinds, access: sent.access }))
    mockApi.stop.mockResolvedValue({ available: true, sharing: null })
    jest.spyOn(Alert, 'alert').mockImplementation(() => {})
})

describe('useHealthSharing', () => {
    it('asks the phone, tells the workspace, then sends the days before it says it is shared', async () => {
        const result = await mounted({ available: true, sharing: null })
        let readable: HealthKind[] | null = null
        await act(async () => {
            readable = await result.current.share(['steps', 'sleep'], MAYA)
        })
        expect(readable).toEqual(['steps', 'sleep'])
        expect(mockApi.share.mock.calls[0]?.[1]).toEqual({ source: 'health-connect', deviceId: 'this-phone', kinds: ['steps', 'sleep'], access: MAYA })
        expect(mockApi.share.mock.invocationCallOrder[0]!).toBeLessThan(mockSync.mock.invocationCallOrder[0]!)
        expect(mockKept.keep).toHaveBeenCalled()
        expect(mockFollow).toHaveBeenCalled()
        expect(result.current.shared?.kinds).toEqual(['steps', 'sleep'])
    })

    it('sends nothing when everything was refused, and says so', async () => {
        const result = await mounted({ available: true, sharing: null })
        mockReader.ask.mockResolvedValue({ allowed: [], background: 'refused' })
        await act(async () => {
            await result.current.share(['steps'], NOBODY)
        })
        expect(result.current.sharing.phase).toBe('refused')
        expect(mockApi.share).not.toHaveBeenCalled()
    })

    it('sends to the store when Health Connect is missing', async () => {
        const result = await mounted({ available: true, sharing: null })
        mockReader.status.mockResolvedValue('missing')
        await act(async () => {
            await result.current.share(['steps'], NOBODY)
        })
        expect(result.current.sharing.phase).toBe('missing')
        expect(mockReader.ask).not.toHaveBeenCalled()
    })

    it('says why the workspace refused, and can be tried again', async () => {
        const result = await mounted({ available: true, sharing: null })
        mockApi.share.mockRejectedValueOnce(new ApiError(409, 'Update your machine first'))
        await act(async () => {
            await expect(result.current.share(['steps'], NOBODY)).resolves.toBeNull()
        })
        expect(Alert.alert).toHaveBeenCalledWith('Your health data was not shared', 'Update your machine first')
        expect(result.current.sharing.phase).toBe('off')
        expect(mockKept.keep).not.toHaveBeenCalled()
    })

    it('leaves nothing shared when the first days could not be sent', async () => {
        const result = await mounted({ available: true, sharing: null })
        mockSync.mockRejectedValueOnce(new Error('unreadable'))
        await act(async () => {
            await expect(result.current.share(['steps'], NOBODY)).resolves.toBeNull()
        })
        expect(Alert.alert).toHaveBeenCalledWith('Your health data was not shared', 'Try again in a moment.')
        expect(mockApi.stop).toHaveBeenCalled()
        expect(mockKept.forget).toHaveBeenCalled()
        expect(result.current.shared).toBeNull()
        expect(result.current.sharing.kinds).toEqual(HEALTH_KINDS)
    })

    it('keeps a sharing already on when one more kind could not be sent', async () => {
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.shared).not.toBeNull())
        mockSync.mockRejectedValueOnce(new Error('offline'))
        await act(async () => {
            await result.current.share(['steps', 'sleep', 'heart'], MAYA)
        })
        expect(mockApi.stop).not.toHaveBeenCalled()
        expect(result.current.shared).not.toBeNull()
    })

    it('shows the last figures, what is not allowed and that the phone only syncs while it is open', async () => {
        mockReader.grants.mockResolvedValue({ allowed: ['steps'], background: 'refused' })
        mockReader.readDays.mockResolvedValue([day({ steps: 8412 }), day({ sleep: { minutes: 432, start: '2026-12-28T23:00', end: '2026-12-29T06:20' } })])
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.sharing.latest.steps).toBe(8412))
        expect(result.current.sharing).toMatchObject({ kinds: ['steps', 'sleep'], notAllowed: ['sleep'], notice: 'background', syncedAgo: { unit: 'minutes', count: 4 }, latest: { sleepMinutes: 432 } })
    })

    // An iPhone does not tell a refusal from an empty app.
    it('says there is no data yet where the phone does not tell what was refused', async () => {
        mockReader.grants.mockResolvedValue({ allowed: null, background: 'allowed' })
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.sharing.notice).toBe('noData'))
        expect(result.current.sharing.notAllowed).toEqual([])
    })

    it('forgets everything here and there on Stop sharing', async () => {
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.shared).not.toBeNull())
        await act(async () => result.current.stop())
        expect(mockApi.stop).toHaveBeenCalled()
        expect(mockKept.forget).toHaveBeenCalled()
        expect(result.current.shared).toBeNull()
    })

    it('never says the data is not shared when a stop or a change of who reads it failed', async () => {
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.shared).not.toBeNull())
        mockApi.share.mockRejectedValueOnce(new Error('offline'))
        await act(async () => result.current.changeAccess(NOBODY))
        mockApi.stop.mockRejectedValueOnce(new Error('offline'))
        await act(async () => result.current.stop())
        expect(jest.mocked(Alert.alert).mock.calls).toEqual([
            ['Could not save', 'Try again in a moment.'],
            ['Could not save', 'Try again in a moment.']
        ])
        expect(result.current.shared).not.toBeNull()
        expect(result.current.access).toEqual(MAYA)
    })

    it('reads as not shared here when another phone does the sharing', async () => {
        const result = await mounted(sharing({ deviceId: 'another-phone' }))
        expect(result.current.shared).toBeNull()
        expect(result.current.access).toEqual(MAYA)
    })

    it('picks what a card asks for on top of what is shared, without calling it refused', async () => {
        mockReader.grants.mockResolvedValue({ allowed: ['steps'], background: 'allowed' })
        const result = await mounted(sharing(), ['heart'])
        await waitFor(() => expect(result.current.sharing.notAllowed).toEqual(['sleep']))
        expect(result.current.sharing.kinds).toEqual(['steps', 'sleep', 'heart'])
    })

    it('changes who reads it without asking the phone again', async () => {
        const result = await mounted(sharing())
        await waitFor(() => expect(result.current.shared).not.toBeNull())
        await act(async () => result.current.changeAccess({ everyone: true, agentIds: [] }))
        expect(mockApi.share.mock.calls[0]?.[1]).toMatchObject({ kinds: ['steps', 'sleep'], access: { everyone: true, agentIds: [] } })
        expect(mockReader.ask).not.toHaveBeenCalled()
        expect(result.current.access.everyone).toBe(true)
    })

    it('offers nothing on a phone that cannot hold any', async () => {
        mockReader.status.mockResolvedValue('none')
        const result = await mounted({ available: false, sharing: null })
        expect(mockApi.fetch).not.toHaveBeenCalled()
        expect(result.current.offered).toBe(false)
    })
})
