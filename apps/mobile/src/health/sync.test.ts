import type { HealthDataView, HealthKind } from '@rerun/contracts'

import { ApiError } from '@/api/client'

import { localDay } from './days'
import { forgetSharedHere, keepSharedHere, readSharedHere } from './shared-here'
import { syncDueHealth, syncHealth } from './sync'

const mockStore = new Map<string, string>()
const mockReadDays = jest.fn(async (_kinds: readonly HealthKind[], days: readonly Date[]) => days.map(day => ({ date: day.toISOString() })))
const mockSend = jest.fn<Promise<HealthDataView>, [{ workspaceId: number }, { deviceId: string; days: { date: string }[] }]>()
const mockPutHub = jest.fn()
let mockSession: { access_token: string; user: { id: string } } | null = { access_token: 't', user: { id: 'u1' } }

jest.mock('expo-crypto', () => ({ randomUUID: () => 'this-phone' }))
jest.mock('expo-secure-store', () => ({
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItem: () => null,
    getItemAsync: async (key: string) => mockStore.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void mockStore.set(key, value),
}))
jest.mock('./reader', () => ({ healthReader: { source: 'apple-health', readDays: (...args: [readonly HealthKind[], readonly Date[]]) => mockReadDays(...args) } }))
jest.mock('@/api/health', () => ({ sendHealthDays: (...args: [never, never]) => mockSend(...args) }))
jest.mock('@/auth/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: mockSession } }) } } }))
jest.mock('@/data/hub-store', () => ({ putHub: (...args: unknown[]) => mockPutHub(...args) }))

const CALLER = { accessToken: 't', workspaceId: 7 }
const sharedBy = (deviceId: string): HealthDataView => ({ available: true, sharing: { source: 'apple-health', deviceId, kinds: ['steps'], access: { everyone: true, agentIds: [] }, syncedAt: '2026-12-29T10:00:00Z' } })
const daysRead = () => mockReadDays.mock.calls.map(([, days]) => days.length)

beforeEach(async () => {
    jest.clearAllMocks()
    mockSession = { access_token: 't', user: { id: 'u1' } }
    mockSend.mockResolvedValue(sharedBy('this-phone'))
    await forgetSharedHere('u1', 7)
    await forgetSharedHere('u1', 8)
})
afterEach(() => jest.useRealTimers())

describe('syncHealth', () => {
    it('sends 30 days first, then the last days again', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        await syncHealth(CALLER, 'u1')
        await syncHealth(CALLER, 'u1')
        expect(daysRead()).toEqual([30, 3])
        expect(mockReadDays.mock.calls[0]?.[0]).toEqual(['steps'])
        expect(localDay(mockReadDays.mock.calls[1]![1].at(-1)!)).toBe(localDay(new Date()))
        expect(mockSend.mock.calls[0]?.[1].deviceId).toBe('this-phone')
    })

    it('catches up on every day since the phone last synced', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        await syncHealth(CALLER, 'u1')
        jest.useFakeTimers({ now: Date.now() + 5 * 24 * 60 * 60_000, doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] })
        await syncHealth(CALLER, 'u1')
        expect(daysRead()).toEqual([30, 8])
    })

    it('runs once at a time for a workspace', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        await Promise.all([syncHealth(CALLER, 'u1'), syncHealth(CALLER, 'u1')])
        expect(mockSend).toHaveBeenCalledTimes(1)
    })

    it('stops by itself once another phone took over, or sharing stopped elsewhere', async () => {
        for (const view of [sharedBy('another-phone'), { available: true, sharing: null }]) {
            await keepSharedHere('u1', 7, ['steps'])
            mockSend.mockResolvedValueOnce(view)
            await syncHealth(CALLER, 'u1')
            await expect(readSharedHere('u1')).resolves.toEqual({})
        }
        expect(mockSend).toHaveBeenCalledTimes(2)
        await syncHealth(CALLER, 'u1')
        expect(mockSend).toHaveBeenCalledTimes(2)
    })

    it('sends the days again after a failure', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        mockSend.mockRejectedValueOnce(new Error('offline'))
        await expect(syncHealth(CALLER, 'u1')).rejects.toThrow('offline')
        await syncHealth(CALLER, 'u1')
        expect(daysRead()).toEqual([30, 30])
    })

    describe('refused by the workspace', () => {
        const HOUR = 60 * 60_000
        const syncAfter = async (hours: number, error?: ApiError) => {
            jest.useFakeTimers({ now: Date.now() + hours * HOUR, doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] })
            if (error) mockSend.mockRejectedValueOnce(error)
            await syncHealth(CALLER, 'u1').catch(() => null)
        }
        const kept = async () => Boolean((await readSharedHere('u1'))[7])
        const notMember = new ApiError(403, 'Not a member', null, 'notMember')

        it('stops once a person has not been a member for a day', async () => {
            await keepSharedHere('u1', 7, ['steps'])
            await syncAfter(0, notMember)
            await syncAfter(23, notMember)
            expect(await kept()).toBe(true)
            await syncAfter(2, notMember)
            expect(await kept()).toBe(false)
        })

        it('counts again from the next refusal once the days went through', async () => {
            await keepSharedHere('u1', 7, ['steps'])
            await syncAfter(0, notMember)
            await syncAfter(1)
            await syncAfter(30, notMember)
            expect(await kept()).toBe(true)
        })

        it('keeps trying after any other refusal', async () => {
            await keepSharedHere('u1', 7, ['steps'])
            await syncAfter(0, new ApiError(409, 'Update your machine first', null, 'healthDataUnavailable'))
            await syncAfter(48, new ApiError(409, 'Update your machine first', null, 'healthDataUnavailable'))
            expect(await kept()).toBe(true)
        })
    })
})

describe('syncDueHealth', () => {
    it('sends to each workspace this phone shares with, and waits a while before the next time', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        await keepSharedHere('u1', 8, ['sleep'])
        await syncDueHealth()
        expect(mockSend.mock.calls.map(([caller]) => caller.workspaceId).sort()).toEqual([7, 8])
        await syncDueHealth()
        expect(mockSend).toHaveBeenCalledTimes(2)
    })

    it('sends nothing for a person who signed out, nor for the next one', async () => {
        await keepSharedHere('u1', 7, ['steps'])
        mockSession = null
        await syncDueHealth()
        mockSession = { access_token: 't2', user: { id: 'u2' } }
        await syncDueHealth()
        expect(mockSend).not.toHaveBeenCalled()
    })
})
