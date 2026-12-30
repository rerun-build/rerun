import { mkdir, readdir, rm } from 'node:fs/promises'
import { engineSetHealthSharingSchema, HEALTH_DAYS_KEPT, HEALTH_KINDS, healthDaySchema, localIsoDate, type EngineSetHealthSharing, type HealthDay, type HealthKind, type HealthSharingAnswer, type SendHealthDays } from '@rerun/contracts'
import { z } from 'zod'
import { healthDir, memberHealthPath } from '../config/paths.js'
import { parseJsonOr } from '../lib/json.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'
import { shiftDay } from '../lib/local-day.js'
import { readSecretFile, writeSecretFile } from '../secrets/files.js'
import { SealedSecretError } from '../secrets/seal.js'

const memberHealthSchema = engineSetHealthSharingSchema.extend({
    personId: z.string(),
    timezone: z.string().default('UTC'),
    syncedAt: z.string().nullable().default(null),
    days: z.array(healthDaySchema).default([]),
})
export type MemberHealth = z.infer<typeof memberHealthSchema>

const SWEEP_INTERVAL_MS = 3_600_000

const lockOf = (personId: string) => `health-data:${personId}`

function onlyKinds(day: HealthDay, kinds: readonly HealthKind[]): HealthDay {
    const shared = (kind: HealthKind) => kinds.includes(kind)
    return {
        date: day.date,
        steps: shared('steps') ? day.steps : null,
        sleep: shared('sleep') ? day.sleep : null,
        heart: shared('heart') ? day.heart : null,
        workouts: shared('workouts') ? day.workouts : [],
    }
}

// The last 30 days on the person's own calendar, today included, whatever the phone sent.
function keptDays(days: readonly HealthDay[], timezone: string, now: Date): HealthDay[] {
    const oldest = shiftDay(localIsoDate(now, timezone), 1 - HEALTH_DAYS_KEPT)
    return days.filter(day => day.date >= oldest).sort((a, b) => a.date.localeCompare(b.date))
}

async function readFileOf(path: string): Promise<MemberHealth | null> {
    const content = await readSecretFile(path)
    if (content === null) return null
    const parsed = memberHealthSchema.safeParse(parseJsonOr(content, null))
    if (parsed.success) return parsed.data
    logger.warn({ issues: parsed.error.issues.length }, 'health data unreadable: read as not shared')
    return null
}

async function write(health: MemberHealth): Promise<void> {
    await mkdir(healthDir(), { recursive: true, mode: 0o700 })
    await writeSecretFile(memberHealthPath(health.personId), JSON.stringify(health), { seal: true })
}

const answerOf = (health: MemberHealth | null): HealthSharingAnswer => ({
    sharing: health && { source: health.source, deviceId: health.deviceId, kinds: health.kinds, access: health.access, syncedAt: health.syncedAt },
})

export const readHealthSharing = async (personId: string): Promise<HealthSharingAnswer> => answerOf(await readFileOf(memberHealthPath(personId)))

// Another phone starts from nothing: what the one before sent is not what this one measures.
export function setHealthSharing(personId: string, sharing: EngineSetHealthSharing): Promise<HealthSharingAnswer> {
    return withKeyedLock(lockOf(personId), async () => {
        const current = await readFileOf(memberHealthPath(personId))
        const samePhone = current?.deviceId === sharing.deviceId && current.source === sharing.source
        const next: MemberHealth = {
            ...sharing,
            kinds: HEALTH_KINDS.filter(kind => sharing.kinds.includes(kind)),
            access: { everyone: sharing.access.everyone, agentIds: [...new Set(sharing.access.agentIds)] },
            personId,
            timezone: current?.timezone ?? 'UTC',
            syncedAt: samePhone ? current.syncedAt : null,
            days: samePhone ? current.days.map(day => onlyKinds(day, sharing.kinds)) : [],
        }
        await write(next)
        return answerOf(next)
    })
}

// Each day sent replaces the one kept. From a phone that no longer shares, nothing is written: the
// answer names the one that does, or none.
export function addHealthDays(personId: string, sent: SendHealthDays, now = new Date()): Promise<HealthSharingAnswer> {
    return withKeyedLock(lockOf(personId), async () => {
        const current = await readFileOf(memberHealthPath(personId))
        if (!current || current.deviceId !== sent.deviceId) return answerOf(current)
        const replaced = new Set(sent.days.map(day => day.date))
        const days = [...current.days.filter(day => !replaced.has(day.date)), ...sent.days.map(day => onlyKinds(day, current.kinds))]
        const next: MemberHealth = { ...current, timezone: sent.timezone, syncedAt: now.toISOString(), days: keptDays(days, sent.timezone, now) }
        await write(next)
        return answerOf(next)
    })
}

export function forgetHealthData(personId: string): Promise<void> {
    return withKeyedLock(lockOf(personId), () => rm(memberHealthPath(personId), { force: true }))
}

async function sharingPeople(): Promise<string[]> {
    const names = await readdir(healthDir()).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return []
        throw err
    })
    return names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length))
}

function expireDays(personId: string, now: Date): Promise<void> {
    return withKeyedLock(lockOf(personId), async () => {
        const health = await readFileOf(memberHealthPath(personId))
        if (!health?.days.length) return
        const days = keptDays(health.days, health.timezone, now)
        if (days.length === health.days.length) return
        if (days.length > 0) await write({ ...health, days })
        else await rm(memberHealthPath(personId), { force: true })
    })
}

let lastSweepAt = 0

// A phone that went quiet sends nothing that would push its old days out. With the last one goes the
// sharing: a person who left while the machine was unreachable leaves nothing behind.
export async function sweepHealthDataIfDue(now = new Date()): Promise<void> {
    if (now.getTime() - lastSweepAt < SWEEP_INTERVAL_MS) return
    lastSweepAt = now.getTime()
    try {
        for (const personId of await sharingPeople()) await expireDays(personId, now).catch(err => logger.warn({ err }, 'health data past its 30 days not deleted'))
    } catch (err) {
        logger.warn({ err }, 'health data sweep failed')
    }
}

// What the people who chose this coworker share with it. A file this box cannot open is left out: the
// coworker then has no figures rather than a run that fails.
export async function healthSharedWith(agentId: string, now = new Date()): Promise<MemberHealth[]> {
    const shared: MemberHealth[] = []
    for (const personId of await sharingPeople()) {
        let health: MemberHealth | null
        try {
            health = await readFileOf(memberHealthPath(personId))
        } catch (err) {
            if (!(err instanceof SealedSecretError)) throw err
            logger.warn('health data sealed under a key this engine does not hold: left out')
            continue
        }
        if (!health || !(health.access.everyone || health.access.agentIds.includes(agentId))) continue
        shared.push({ ...health, days: keptDays(health.days, health.timezone, now) })
    }
    return shared.sort((a, b) => a.personName.localeCompare(b.personName))
}

// Before the folder of a deleted coworker goes: its id can come back, never with what was shared with it.
export async function forgetHealthAgent(agentId: string): Promise<void> {
    for (const personId of await sharingPeople()) {
        await withKeyedLock(lockOf(personId), async () => {
            const health = await readFileOf(memberHealthPath(personId))
            if (!health?.access.agentIds.includes(agentId)) return
            await write({ ...health, access: { ...health.access, agentIds: health.access.agentIds.filter(id => id !== agentId) } })
        })
    }
}
