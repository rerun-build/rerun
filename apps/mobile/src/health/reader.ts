import { DAY_MS, type HealthKind } from '@rerun/contracts'
import { Linking } from 'react-native'

import { lastDays, localDay, toHealthDays, workoutName, type HealthReadings, type Heart } from './days'
import { HealthKit } from './healthkit'
import type { HealthGrants, HealthReader } from './reader-types'

// Apple Health. An iPhone never tells that a reading was refused: it answers as if there were nothing.
const GRANTS: HealthGrants = { allowed: null, background: 'allowed' }

export const HEALTHKIT_TYPES = {
    steps: ['HKQuantityTypeIdentifierStepCount'],
    sleep: ['HKCategoryTypeIdentifierSleepAnalysis'],
    heart: ['HKQuantityTypeIdentifierHeartRate', 'HKQuantityTypeIdentifierRestingHeartRate'],
    workouts: ['HKWorkoutTypeIdentifier'],
} as const satisfies Record<HealthKind, readonly string[]>

const ONE_DAY = { day: 1 }

function readerOf(kit: NonNullable<typeof HealthKit>): HealthReader {
    const { asleepUnspecified, asleepCore, asleepDeep, asleepREM } = kit.CategoryValueSleepAnalysis
    const ASLEEP: readonly number[] = [asleepUnspecified, asleepCore, asleepDeep, asleepREM]

    const readSteps = async (from: Date, to: Date) => {
        const found = await kit.queryStatisticsCollectionForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], from, ONE_DAY, { filter: { date: { startDate: from, endDate: to } }, unit: 'count' })
        return new Map(found.flatMap(day => (day.startDate && day.sumQuantity ? [[localDay(day.startDate), day.sumQuantity.quantity] as const] : [])))
    }

    const readHeart = async (from: Date, to: Date) => {
        const options = { filter: { date: { startDate: from, endDate: to } }, unit: 'count/min' } as const
        const [beats, resting] = await Promise.all([kit.queryStatisticsCollectionForQuantity('HKQuantityTypeIdentifierHeartRate', ['discreteAverage', 'discreteMin', 'discreteMax'], from, ONE_DAY, options), kit.queryStatisticsCollectionForQuantity('HKQuantityTypeIdentifierRestingHeartRate', ['discreteAverage'], from, ONE_DAY, options)])
        const heart = new Map<string, Partial<Heart>>()
        for (const day of beats) if (day.startDate) heart.set(localDay(day.startDate), { average: day.averageQuantity?.quantity, min: day.minimumQuantity?.quantity, max: day.maximumQuantity?.quantity })
        for (const day of resting) if (day.startDate) heart.set(localDay(day.startDate), { ...heart.get(localDay(day.startDate)), resting: day.averageQuantity?.quantity })
        return heart
    }

    // From the evening before: the first night started then.
    const readSleep = async (from: Date, to: Date) => {
        const samples = await kit.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, ascending: true, filter: { date: { startDate: new Date(from.getTime() - DAY_MS), endDate: to } } })
        return samples.filter(sample => ASLEEP.includes(sample.value)).map(sample => ({ start: sample.startDate, end: sample.endDate }))
    }

    const readWorkouts = async (from: Date, to: Date) => {
        const found = await kit.queryWorkoutSamples({ limit: 0, ascending: true, filter: { date: { startDate: from, endDate: to } } })
        return found.map(workout => ({ type: workoutName(kit.WorkoutActivityType[workout.workoutActivityType]), start: workout.startDate, minutes: workout.duration.quantity / 60 }))
    }

    return {
        source: 'apple-health',
        status: async () => 'ready',
        ask: async kinds => {
            await kit.requestAuthorization({ toRead: kinds.flatMap(kind => HEALTHKIT_TYPES[kind]) })
            return GRANTS
        },
        grants: async () => GRANTS,
        // Refused as a whole while the phone is locked: read again at the next wake.
        readDays: async (kinds, days) => {
            const from = days[0] ?? lastDays(1)[0]!
            const to = new Date()
            const [steps, asleep, heart, workouts] = await Promise.all([kinds.includes('steps') ? readSteps(from, to) : undefined, kinds.includes('sleep') ? readSleep(from, to) : undefined, kinds.includes('heart') ? readHeart(from, to) : undefined, kinds.includes('workouts') ? readWorkouts(from, to) : undefined])
            return toHealthDays(days, { steps, asleep, heart, workouts } satisfies HealthReadings)
        },
        openSettings: () => void Linking.openURL('x-apple-health://'),
        openStore: () => {},
    }
}

export const healthReader: HealthReader | null = HealthKit && readerOf(HealthKit)
