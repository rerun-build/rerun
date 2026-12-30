import { lastDays, localDay } from './days'
import type { HealthReader } from './reader-types'

const mockConnect = {
    SleepStageType: { AWAKE: 1, SLEEPING: 2, OUT_OF_BED: 3 },
    ExerciseType: { RUNNING: 56 },
    SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
    HealthConnectFeature: { READ_HEALTH_DATA_IN_BACKGROUND: 5 },
    FeatureStatus: { AVAILABLE: 2 },
    getSdkStatus: jest.fn(async () => 3),
    initialize: jest.fn(async () => true),
    getGrantedPermissions: jest.fn(async (): Promise<{ accessType: string; recordType: string }[]> => []),
    getFeatureStatus: jest.fn(async () => 2),
    requestPermission: jest.fn(async () => []),
    aggregateGroupByPeriod: jest.fn(),
    readRecords: jest.fn(),
    openHealthConnectSettings: jest.fn(),
}
jest.mock('react-native-health-connect', () => mockConnect)
const mockExtra: { healthData?: boolean } = {}
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: mockExtra } } }))

const read = (...recordTypes: string[]) => recordTypes.map(recordType => ({ accessType: 'read', recordType }))
const granted = (...recordTypes: string[]) => mockConnect.getGrantedPermissions.mockResolvedValue(read(...recordTypes))

function loadReader(native: boolean): HealthReader | null {
    let reader: HealthReader | null = null
    // The registry of these modules is their own: replaced from outside, it would change nothing for them.
    jest.isolateModules(() => {
        const { TurboModuleRegistry } = require('react-native') as typeof import('react-native')
        const get = TurboModuleRegistry.get
        jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(name => (name === 'HealthConnect' ? ((native ? {} : null) as never) : get(name)))
        reader = (require('./reader.android') as typeof import('./reader.android')).healthReader
    })
    return reader
}

beforeEach(() => {
    jest.clearAllMocks()
    mockConnect.getSdkStatus.mockResolvedValue(3)
    mockConnect.getFeatureStatus.mockResolvedValue(2)
})

it('offers nothing in a build that predates it', () => {
    expect(loadReader(false)).toBeNull()
})

it('offers nothing in a build made without health data, though the library is there', () => {
    mockExtra.healthData = false
    expect(loadReader(true)).toBeNull()
    delete mockExtra.healthData
    expect(loadReader(true)).not.toBeNull()
})

describe('Health Connect', () => {
    const reader = loadReader(true)!

    it('says when the app is to install, and when the phone cannot', async () => {
        await expect(reader.status()).resolves.toBe('ready')
        mockConnect.getSdkStatus.mockResolvedValue(2)
        await expect(reader.status()).resolves.toBe('missing')
        mockConnect.getSdkStatus.mockResolvedValue(1)
        await expect(reader.status()).resolves.toBe('none')
    })

    it('asks for what is picked and for the background, and only once', async () => {
        granted()
        await reader.ask(['steps', 'heart'])
        expect(mockConnect.requestPermission).toHaveBeenCalledWith(read('Steps', 'HeartRate', 'RestingHeartRate', 'BackgroundAccessPermission'))
        mockConnect.requestPermission.mockClear()
        granted('Steps', 'BackgroundAccessPermission')
        await expect(reader.ask(['steps'])).resolves.toEqual({ allowed: ['steps'], background: 'allowed' })
        expect(mockConnect.requestPermission).not.toHaveBeenCalled()
    })

    it('tells a background refused from one the phone does not have', async () => {
        granted('Steps')
        await expect(reader.grants()).resolves.toEqual({ allowed: ['steps'], background: 'refused' })
        mockConnect.getFeatureStatus.mockResolvedValue(1)
        await expect(reader.grants()).resolves.toEqual({ allowed: ['steps'], background: 'unavailable' })
    })

    it('leaves out a kind turned off in Health Connect, and a day nothing measured', async () => {
        granted('Steps')
        const days = lastDays(2)
        const [before, today] = days.map(localDay) as [string, string]
        mockConnect.aggregateGroupByPeriod.mockResolvedValue([
            { startTime: `${before}T00:00`, result: { COUNT_TOTAL: 0, dataOrigins: [] } },
            { startTime: `${today}T00:00`, result: { COUNT_TOTAL: 8412, dataOrigins: ['com.watch'] } },
        ])
        const read = await reader.readDays(['steps', 'sleep'], days)
        expect(read.map(day => [day.date, day.steps, day.sleep])).toEqual([
            [before, null, null],
            [today, 8412, null],
        ])
        expect(mockConnect.readRecords).not.toHaveBeenCalled()
    })

    // Health Connect refuses a time without its zone, and turns the instant into local days by itself.
    it('gives every time as an instant', async () => {
        granted('Steps', 'HeartRate', 'RestingHeartRate', 'SleepSession', 'ExerciseSession')
        mockConnect.aggregateGroupByPeriod.mockResolvedValue([])
        mockConnect.readRecords.mockResolvedValue({ records: [] })
        const days = lastDays(2)
        await reader.readDays(['steps', 'sleep', 'heart', 'workouts'], days)
        const filters = [...mockConnect.aggregateGroupByPeriod.mock.calls.map(([request]) => request), ...mockConnect.readRecords.mock.calls.map(([, options]) => options)].map(({ timeRangeFilter }) => timeRangeFilter)
        expect(filters).toHaveLength(5)
        for (const { startTime, endTime } of filters) expect([startTime, endTime]).toEqual([new Date(startTime).toISOString(), new Date(endTime).toISOString()])
        expect(mockConnect.aggregateGroupByPeriod.mock.calls[0]?.[0].timeRangeFilter.startTime).toBe(days[0]!.toISOString())
    })

    it('reads every page of the nights, without the time awake', async () => {
        granted('SleepSession')
        const midnight = lastDays(1)[0]!
        const time = (minutes: number) => new Date(midnight.getTime() + minutes * 60_000).toISOString()
        const session = (from: number, to: number) => ({ startTime: time(from), endTime: time(to), stages: [{ stage: 2, startTime: time(from), endTime: time(to - 10) }, { stage: 1, startTime: time(to - 10), endTime: time(to) }] })
        mockConnect.readRecords.mockResolvedValueOnce({ records: [session(0, 130)], pageToken: 'next' }).mockResolvedValueOnce({ records: [session(130, 260)], pageToken: '' })
        const [today] = await reader.readDays(['sleep'], [midnight])
        expect(mockConnect.readRecords).toHaveBeenCalledTimes(2)
        expect(today?.sleep?.minutes).toBe(240)
    })

    it('names a workout by its type', async () => {
        granted('ExerciseSession')
        const midnight = lastDays(1)[0]!
        mockConnect.readRecords.mockResolvedValueOnce({ records: [{ exerciseType: 56, startTime: midnight.toISOString(), endTime: new Date(midnight.getTime() + 42 * 60_000).toISOString() }] })
        const [today] = await reader.readDays(['workouts'], [midnight])
        expect(today?.workouts).toEqual([{ type: 'running', start: `${localDay(midnight)}T00:00`, minutes: 42 }])
    })
})
