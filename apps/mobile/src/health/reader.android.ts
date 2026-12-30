import { DAY_MS, HEALTH_KINDS, type HealthKind } from '@rerun/contracts'
import Constants from 'expo-constants'
import { Linking, TurboModuleRegistry } from 'react-native'

import { lastDays, toHealthDays, workoutName, type HealthReadings, type Heart, type Span, type Workout } from './days'
import type { HealthGrants, HealthReader } from './reader-types'

type HealthConnectModule = typeof import('react-native-health-connect')

const STORE = 'market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding'

const RECORDS = {
    steps: ['Steps'],
    sleep: ['SleepSession'],
    heart: ['HeartRate', 'RestingHeartRate'],
    workouts: ['ExerciseSession'],
} as const satisfies Record<HealthKind, readonly string[]>
type HealthRecord = (typeof RECORDS)[HealthKind][number]

const BACKGROUND = { accessType: 'read', recordType: 'BackgroundAccessPermission' } as const
const ONE_DAY = { period: 'DAYS', length: 1 } as const

// Null in a build older than Health Connect (asked for blindly, it would throw while the app starts), and
// in one made with RERUN_MOBILE_HEALTH=off.
function load(): HealthConnectModule | null {
    if (Constants.expoConfig?.extra?.healthData === false) return null
    if (!TurboModuleRegistry.get('HealthConnect')) return null
    try {
        return require('react-native-health-connect') as HealthConnectModule
    } catch {
        return null
    }
}

function readerOf(connect: HealthConnectModule): HealthReader {
    const { AWAKE, OUT_OF_BED } = connect.SleepStageType
    // Awake in bed has no name in the library.
    const UP: readonly number[] = [AWAKE, OUT_OF_BED, 7]
    const EXERCISES = new Map<number, string>(Object.entries(connect.ExerciseType).map(([name, type]) => [type, name]))

    const status: HealthReader['status'] = async () => {
        const found = await connect.getSdkStatus()
        if (found === connect.SdkAvailabilityStatus.SDK_AVAILABLE) return 'ready'
        return found === connect.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ? 'missing' : 'none'
    }

    const granted = async (): Promise<ReadonlySet<string>> => {
        await connect.initialize()
        return new Set((await connect.getGrantedPermissions()).filter(permission => permission.accessType === 'read').map(permission => permission.recordType))
    }

    const readsInBackground = async () => (await connect.getFeatureStatus(connect.HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND)) === connect.FeatureStatus.AVAILABLE

    const grants = async (): Promise<HealthGrants> => {
        const names = await granted()
        return { allowed: HEALTH_KINDS.filter(kind => RECORDS[kind].some(record => names.has(record))), background: names.has(BACKGROUND.recordType) ? 'allowed' : (await readsInBackground()) ? 'refused' : 'unavailable' }
    }

    const between = (from: Date, to: Date) => ({ operator: 'between', startTime: from.toISOString(), endTime: to.toISOString() }) as const

    const readSteps = async (from: Date, to: Date) => {
        const found = await connect.aggregateGroupByPeriod({ recordType: 'Steps', timeRangeFilter: between(from, to), timeRangeSlicer: ONE_DAY })
        return new Map(found.filter(day => day.result.dataOrigins.length > 0).map(day => [day.startTime.slice(0, 10), day.result.COUNT_TOTAL]))
    }

    const readBeats = (recordType: 'HeartRate' | 'RestingHeartRate', from: Date, to: Date) => connect.aggregateGroupByPeriod({ recordType, timeRangeFilter: between(from, to), timeRangeSlicer: ONE_DAY })

    const readHeart = async (from: Date, to: Date, names: ReadonlySet<string>) => {
        const [beats, resting] = await Promise.all([names.has('HeartRate') ? readBeats('HeartRate', from, to) : [], names.has('RestingHeartRate') ? readBeats('RestingHeartRate', from, to) : []])
        const heart = new Map<string, Partial<Heart>>()
        for (const { startTime, result } of beats) heart.set(startTime.slice(0, 10), { average: result.BPM_AVG, min: result.BPM_MIN, max: result.BPM_MAX })
        for (const { startTime, result } of resting) heart.set(startTime.slice(0, 10), { ...heart.get(startTime.slice(0, 10)), resting: result.BPM_AVG })
        return heart
    }

    const readAll = async <T extends 'SleepSession' | 'ExerciseSession'>(recordType: T, from: Date, to: Date) => {
        const records: Awaited<ReturnType<typeof connect.readRecords<T>>>['records'] = []
        let pageToken: string | undefined
        do {
            const page = await connect.readRecords(recordType, { timeRangeFilter: between(from, to), ...(pageToken && { pageToken }) })
            records.push(...page.records)
            pageToken = page.pageToken || undefined
        } while (pageToken)
        return records
    }

    // From the evening before: the first night started then.
    const readSleep = async (from: Date, to: Date): Promise<Span[]> => {
        const sessions = await readAll('SleepSession', new Date(from.getTime() - DAY_MS), to)
        return sessions.flatMap(session => {
            const measured = session.stages?.length ? session.stages.filter(stage => !UP.includes(stage.stage)) : [session]
            return measured.map(span => ({ start: new Date(span.startTime), end: new Date(span.endTime) }))
        })
    }

    const readWorkouts = async (from: Date, to: Date): Promise<Workout[]> => {
        const sessions = await readAll('ExerciseSession', from, to)
        return sessions.map(session => {
            const start = new Date(session.startTime)
            return { type: workoutName(EXERCISES.get(session.exerciseType)), start, minutes: (new Date(session.endTime).getTime() - start.getTime()) / 60_000 }
        })
    }

    return {
        source: 'health-connect',
        status,
        ask: async kinds => {
            const records: HealthRecord[] = kinds.flatMap(kind => RECORDS[kind])
            const before = await granted()
            const background = await readsInBackground()
            if (records.some(record => !before.has(record)) || (background && !before.has(BACKGROUND.recordType))) await connect.requestPermission([...records.map(recordType => ({ accessType: 'read', recordType }) as const), ...(background ? [BACKGROUND] : [])])
            return grants()
        },
        grants,
        // A kind turned off in Health Connect is left out: read anyway, it would fail the others.
        readDays: async (kinds, days) => {
            const names = await granted()
            const reads = (kind: HealthKind) => kinds.includes(kind) && RECORDS[kind].some(record => names.has(record))
            const from = days[0] ?? lastDays(1)[0]!
            const to = new Date()
            const [steps, asleep, heart, workouts] = await Promise.all([reads('steps') ? readSteps(from, to) : undefined, reads('sleep') ? readSleep(from, to) : undefined, reads('heart') ? readHeart(from, to, names) : undefined, reads('workouts') ? readWorkouts(from, to) : undefined])
            return toHealthDays(days, { steps, asleep, heart, workouts } satisfies HealthReadings)
        },
        openSettings: () => connect.openHealthConnectSettings(),
        openStore: () => void Linking.openURL(STORE),
    }
}

const HealthConnect = load()

export const healthReader: HealthReader | null = HealthConnect && readerOf(HealthConnect)
