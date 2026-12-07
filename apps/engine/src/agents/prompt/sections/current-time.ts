import { validTimeZone } from '@rerun/contracts'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const utcDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const utcTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

const zoneDay = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const zoneTime = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function zoneOffset(timeZone: string, now: Date): string {
    return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(now).find(part => part.type === 'timeZoneName')?.value ?? ''
}

// Day granularity only: the state of the workspace is sent again each time it changes, so an hour in
// here would send it on every single turn instead of once a day. With the workspace's zone, the day is the one of
// that zone, so it turns at its midnight.
export function currentTimeNote(now: Date = new Date(), timezone?: string | null): string {
    const zone = validTimeZone(timezone)
    if (!zone) {
        return `Today is ${utcDay.format(now)} (UTC). Your training data is not a clock, so never state or assume a date from it. Every user message ends with a <now> block carrying the exact UTC timestamp of that turn: read it whenever a date, a duration, or a deadline matters, and if it disagrees with this line the block wins, because a long run can cross midnight. Every other timestamp you read, in a tool result or in these instructions, is UTC too. The user may live in another timezone, so name the timezone you mean when you state a date or a time, or ask which one they are on when the difference changes the answer.`
    }
    return `Today is ${zoneDay(zone).format(now)} in ${zone}, the time zone of this workspace. Your training data is not a clock, so never state or assume a date from it. Every user message ends with a <now> block carrying the exact timestamp of that turn, in UTC and in ${zone}: read it whenever a date, a duration, or a deadline matters, and if it disagrees with this line the block wins, because a long run can cross midnight. Every other timestamp you read, in a tool result or in these instructions, is UTC unless it names another zone: convert it before you state it. Give dates and hours in ${zone}, in your messages, reports and alerts alike, unless the user asks for another zone or a routine you run names its own. A routine you create without a timezone runs in ${zone}.`
}

export function nowBlock(now: Date = new Date(), timezone?: string | null): string {
    const iso = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
    const zone = validTimeZone(timezone)
    if (!zone) return section('now', `${iso} (${utcDay.format(now)}, ${utcTime.format(now)} UTC)`)
    return section('now', `${iso} (${zoneDay(zone).format(now)}, ${zoneTime(zone).format(now)} in ${zone}, ${zoneOffset(zone, now)})`)
}

export const currentTimeSection: PromptSection = ({ agent }) => section('current_time', currentTimeNote(undefined, agent.config.timezone))
