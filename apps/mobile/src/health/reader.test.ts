import { Platform } from 'react-native'

import { lastDays, localDay } from './days'
import type { HealthReader } from './reader-types'

const mockKit = {
    CategoryValueSleepAnalysis: { inBed: 0, asleepUnspecified: 1, awake: 2, asleepCore: 3, asleepDeep: 4, asleepREM: 5 },
    WorkoutActivityType: { 37: 'running' },
    requestAuthorization: jest.fn(async () => true),
    queryStatisticsCollectionForQuantity: jest.fn(),
    queryCategorySamples: jest.fn(),
    queryWorkoutSamples: jest.fn(),
}
jest.mock('./healthkit', () => ({ HealthKit: mockKit }))

// Android has its own reader (reader.android.test.ts).
const onIphone = Platform.OS === 'ios' ? describe : describe.skip

onIphone('Apple Health', () => {
    const reader = () => (require('./reader') as { healthReader: HealthReader }).healthReader
    const midnight = lastDays(1)[0]!
    const today = localDay(midnight)
    const after = (minutes: number) => new Date(midnight.getTime() + minutes * 60_000)

    it('asks for the types of what is picked, and never claims to know what was refused', async () => {
        await expect(reader().ask(['steps', 'sleep'])).resolves.toEqual({ allowed: null, background: 'allowed' })
        expect(mockKit.requestAuthorization).toHaveBeenCalledWith({ toRead: ['HKQuantityTypeIdentifierStepCount', 'HKCategoryTypeIdentifierSleepAnalysis'] })
    })

    it('sums the day up, the time in bed or awake left out', async () => {
        mockKit.queryStatisticsCollectionForQuantity.mockImplementation(async (type: string) => {
            if (type.endsWith('StepCount')) return [{ startDate: midnight, sumQuantity: { quantity: 8412 } }]
            if (type.endsWith('RestingHeartRate')) return [{ startDate: midnight, averageQuantity: { quantity: 54 } }]
            return [{ startDate: midnight, averageQuantity: { quantity: 71 }, minimumQuantity: { quantity: 48 }, maximumQuantity: { quantity: 150 } }]
        })
        mockKit.queryCategorySamples.mockResolvedValue([
            { value: 0, startDate: after(0), endDate: after(480) },
            { value: 3, startDate: after(10), endDate: after(250) },
            { value: 2, startDate: after(250), endDate: after(260) },
            { value: 5, startDate: after(260), endDate: after(440) },
        ])
        mockKit.queryWorkoutSamples.mockResolvedValue([{ workoutActivityType: 37, startDate: after(600), duration: { quantity: 1800 } }])
        await expect(reader().readDays(['steps', 'sleep', 'heart', 'workouts'], [midnight])).resolves.toEqual([
            {
                date: today,
                steps: 8412,
                sleep: { minutes: 420, start: `${today}T00:10`, end: `${today}T07:20` },
                heart: { resting: 54, average: 71, min: 48, max: 150 },
                workouts: [{ type: 'running', start: `${today}T10:00`, minutes: 30 }],
            },
        ])
    })

    it('reads only what is shared', async () => {
        jest.clearAllMocks()
        mockKit.queryStatisticsCollectionForQuantity.mockResolvedValue([])
        await reader().readDays(['steps'], [midnight])
        expect(mockKit.queryStatisticsCollectionForQuantity).toHaveBeenCalledTimes(1)
        expect(mockKit.queryCategorySamples).not.toHaveBeenCalled()
        expect(mockKit.queryWorkoutSamples).not.toHaveBeenCalled()
    })
})
