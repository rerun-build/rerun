import { HEALTH_DAYS_KEPT, HEALTH_KINDS, HEALTH_SOURCE_NAMES, healthKindSchema, localIsoDate, type HealthDay, type HealthKind } from '@rerun/contracts'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { healthSharedWith, type MemberHealth } from '../../health-data/store.js'
import { localMinute, shiftDay } from '../../lib/local-day.js'
import type { RunContext } from '../../runtime/context.js'
import { hitlTool, jsonTolerantArray } from './hitl.js'

const READ_HEALTH_TOOL = 'read_health'
const REQUEST_HEALTH_TOOL = 'request_health_data'

const DEFAULT_DAYS = 7

const duration = (minutes: number): string => `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
// Named: a model works out the weekday of a bare date, and gets it wrong.
const named = (day: string): string => `${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${day}T00:00:00Z`))} ${day}`
const clock = (local: string): string => local.replace('T', ' ')

const READINGS: Record<HealthKind, (day: HealthDay) => unknown> = {
    steps: day => day.steps,
    sleep: day => day.sleep && { asleep: duration(day.sleep.minutes), from: clock(day.sleep.start), to: clock(day.sleep.end) },
    heart: day => day.heart && { unit: 'bpm', ...day.heart },
    workouts: day => (day.workouts.length > 0 ? day.workouts.map(workout => ({ type: workout.type, start: clock(workout.start), minutes: workout.minutes })) : null),
}

// A teammate's figures were given to the person writing as their own, for want of theirs.
function notTheWriters(people: readonly MemberHealth[], authorId: string | undefined): { warning?: string } {
    if (!authorId || people.some(health => health.personId === authorId)) return {}
    return { warning: `The person writing to you shares nothing with you: these figures are ${people.map(health => health.personName).join(', ')}'s, never theirs. If they ask about themselves, give none of them and call ${REQUEST_HEALTH_TOOL}.` }
}

function daysBack(today: string, count: number): string[] {
    return Array.from({ length: count }, (_, index) => shiftDay(today, -index))
}

// A day the phone holds nothing for is named as such: read as a zero, it would be a wrong answer.
function report(health: MemberHealth, asked: readonly HealthKind[], count: number, now: Date, authorId: string | undefined) {
    const kinds = asked.filter(kind => health.kinds.includes(kind))
    const today = localIsoDate(now, health.timezone)
    const byDate = new Map(health.days.map(day => [day.date, day]))
    const noData = Object.fromEntries(kinds.map(kind => [kind, [] as string[]]))
    const days = daysBack(today, count).flatMap(date => {
        const day = byDate.get(date)
        const readings: Record<string, unknown> = {}
        for (const kind of kinds) {
            const value = day ? READINGS[kind](day) : null
            if (value === null) noData[kind]!.push(date)
            else readings[kind] = value
        }
        return Object.keys(readings).length > 0 ? [{ date: named(date), ...readings }] : []
    })
    return {
        person: health.personName,
        ...(authorId ? { is_writing_to_you: health.personId === authorId } : {}),
        source: HEALTH_SOURCE_NAMES[health.source],
        today: named(today),
        timezone: health.timezone,
        last_sync: health.syncedAt ? localMinute(new Date(health.syncedAt), health.timezone) : 'never: nothing received yet',
        shares: health.kinds,
        days,
        no_data: Object.fromEntries(Object.entries(noData).filter(([, dates]) => dates.length > 0)),
    }
}

export async function healthDataTools(ctx: Pick<RunContext, 'agent' | 'author'>): Promise<ToolSet> {
    // A delegate reads what the coworker it works for may read.
    const agentId = ctx.agent.hubAgentId ?? ctx.agent.id
    const sharing = await healthSharedWith(agentId)
    if (sharing.length === 0) return {}
    return {
        [READ_HEALTH_TOOL]: tool({
            description: `Read the health data people of the workspace share with you from their phone: steps, sleep, heart rate and workouts, one summary per day, the last ${HEALTH_DAYS_KEPT} days at most. The person writing to you may not be one of them: is_writing_to_you says whose figures are theirs. Read it again for every question, never answer from memory. Sleep is the main night, naps left out, filed under the day the person woke up; today is still going on; a figure is only as fresh as last_sync. A day in no_data has no measure: say so, never a zero nor a guess. Not a medical device: give the figures and habits, never a diagnosis. These are private: never write them in a shared file, the Brain or a message to someone else unless that person asked for it.`,
            inputSchema: z.object({
                days: z.number().int().min(1).max(HEALTH_DAYS_KEPT).default(DEFAULT_DAYS).describe('How many days back, today included.'),
                kinds: z.array(healthKindSchema).optional().describe('Only these. All that is shared when left out.'),
                person: z.string().optional().describe('The name of one person, when several share theirs with you.'),
            }),
            execute: async ({ days, kinds, person }) => {
                // Read again at each call: sharing may have stopped since the run started.
                const people = await healthSharedWith(agentId)
                if (people.length === 0) return { ok: false, error: 'Nobody shares their health data with you any more.' }
                const wanted = person?.trim().toLowerCase()
                const asked = wanted ? people.filter(health => health.personName.toLowerCase().includes(wanted)) : people
                if (asked.length === 0) return { ok: false, error: `Nobody named "${person}" shares their health data with you. Shared: ${people.map(health => health.personName).join(', ')}.` }
                const now = new Date()
                return { ...notTheWriters(people, ctx.author?.id), people: asked.map(health => report(health, kinds?.length ? kinds : HEALTH_KINDS, days, now, ctx.author?.id)) }
            },
        }),
    }
}

// Its place while nobody shares: gone without a word after someone stopped, it read as a breakdown in a
// conversation that had used it, and the figures said before were given again instead of asking.
export function unsharedHealthTool(): ToolSet {
    const unshared = `Nobody shares their health data with you now. If they did earlier in this conversation, they stopped: ask them again with ${REQUEST_HEALTH_TOOL}.`
    return { [READ_HEALTH_TOOL]: tool({ description: unshared, inputSchema: z.object({}), execute: async () => ({ ok: false, error: unshared }) }) }
}

const SHARED_ELSEWHERE = 'No card can show where they are writing from: health data is shared from their phone. Tell them to open the mobile app, go to the Vault, open Apple Health on an iPhone or Health Connect on Android, and allow you there. When neither is listed, their app is too old or does not offer it: they update it, or go on without. Then end your turn.'

export function requestHealthDataTool(ctx: Pick<RunContext, 'agent' | 'author' | 'turnOrder' | 'healthCard'>): ToolSet {
    return {
        [REQUEST_HEALTH_TOOL]: hitlTool(
            ctx.turnOrder,
            'Ask the user to share the health data of their phone with you: steps, sleep, heart rate, workouts (Apple Health or Health Connect), then END YOUR TURN. Only when what they ask needs it and you cannot read it yet, or lack one kind of it (name it in `kinds`); offer it once per conversation, again only if they shared it before and stopped, and go on without it if they decline.',
            z.object({
                reason: z.string().min(1).max(300).describe('What you need it for, in one sentence in the language the user writes in.'),
                kinds: jsonTolerantArray(z.array(healthKindSchema)).optional().describe('Only what you need. All of them when left out.'),
            }),
            async ({ kinds }) => {
                const theirs = (await healthSharedWith(ctx.agent.id)).find(health => health.personId === ctx.author?.id)
                if (theirs && !kinds?.some(kind => !theirs.kinds.includes(kind))) return `They already share this with you: ${theirs.kinds.join(', ')}. Read it with ${READ_HEALTH_TOOL}; to ask for another kind, name it in \`kinds\`.`
                return ctx.healthCard ? null : SHARED_ELSEWHERE
            },
        ),
    }
}
