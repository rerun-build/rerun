import { z } from 'zod'

// What a person's phone shares with their coworkers, out of Health Connect or Apple Health: one summary
// per day, never the measures themselves.
export const HEALTH_KINDS = ['steps', 'sleep', 'heart', 'workouts'] as const
export const healthKindSchema = z.enum(HEALTH_KINDS)
export type HealthKind = z.infer<typeof healthKindSchema>

export const HEALTH_SOURCES = ['health-connect', 'apple-health'] as const
export const healthSourceSchema = z.enum(HEALTH_SOURCES)
export type HealthSource = z.infer<typeof healthSourceSchema>

export const HEALTH_DAYS_KEPT = 30
export const HEALTH_WORKOUTS_PER_DAY_MAX = 20

const localDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
// The person's own clock, so a night or a run reads the same wherever the box is.
const localTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
const minutesSchema = z.number().int().min(0).max(2880)
const beatsSchema = z.number().int().min(0).max(400)

// `null` says the phone holds nothing for that day, which is not a zero. `sleep` is the main sleep, naps
// left out, filed under the day the person woke up.
export const healthDaySchema = z.object({
    date: localDaySchema,
    steps: z.number().int().min(0).max(1_000_000).nullable(),
    sleep: z.object({ minutes: minutesSchema, start: localTimeSchema, end: localTimeSchema }).nullable(),
    heart: z.object({ resting: beatsSchema.nullable(), average: beatsSchema.nullable(), min: beatsSchema.nullable(), max: beatsSchema.nullable() }).nullable(),
    workouts: z.array(z.object({ type: z.string().trim().min(1).max(40), start: localTimeSchema, minutes: minutesSchema })).max(HEALTH_WORKOUTS_PER_DAY_MAX),
})
export type HealthDay = z.infer<typeof healthDaySchema>

export const healthAccessSchema = z.object({ everyone: z.boolean(), agentIds: z.array(z.string().min(1).max(100)).max(500) })
export type HealthAccess = z.infer<typeof healthAccessSchema>

const deviceIdSchema = z.string().min(1).max(100)

// One phone shares at a time, the last one that asked to: `deviceId` names it.
export const setHealthSharingSchema = z.object({
    source: healthSourceSchema,
    deviceId: deviceIdSchema,
    kinds: z.array(healthKindSchema).min(1),
    access: healthAccessSchema,
})
export type SetHealthSharing = z.infer<typeof setHealthSharingSchema>

// What the hub sends the box: the same, with the name the coworkers read.
export const engineSetHealthSharingSchema = setHealthSharingSchema.extend({ personName: z.string().trim().min(1).max(200) })
export type EngineSetHealthSharing = z.infer<typeof engineSetHealthSharingSchema>

export const sendHealthDaysSchema = z.object({
    deviceId: deviceIdSchema,
    timezone: z.string().min(1).max(64),
    days: z.array(healthDaySchema).max(HEALTH_DAYS_KEPT + 1),
})
export type SendHealthDays = z.infer<typeof sendHealthDaysSchema>

export const healthSharingSchema = z.object({
    source: healthSourceSchema,
    deviceId: z.string(),
    kinds: z.array(healthKindSchema),
    access: healthAccessSchema,
    syncedAt: z.string().nullable(),
})
export type HealthSharingState = z.infer<typeof healthSharingSchema>

// `sharing`: null while the person shares nothing. Days sent by a phone that no longer shares are
// dropped, and the answer tells it so: `sharing` is null or names another `deviceId`.
export const healthSharingStateSchema = z.object({ sharing: healthSharingSchema.nullable() })
export type HealthSharingAnswer = z.infer<typeof healthSharingStateSchema>

// What the app reads: `available` is false on a machine that predates health data, for the team of an
// organization, or with no machine; the app then offers nothing.
export const healthDataViewSchema = healthSharingStateSchema.extend({ available: z.boolean() })
export type HealthDataView = z.infer<typeof healthDataViewSchema>
