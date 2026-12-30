import { everyWeeksOf, nextRunOnWeeks, ROUTINE_WEEKDAYS, validTimeZone } from '@rerun/contracts'
import { formatDate, formatList, weekdayName } from '@rerun/i18n/format'
import { Cron } from 'croner'
import cronstrue from 'cronstrue'
import 'cronstrue/locales/ar'
import 'cronstrue/locales/bg'
import 'cronstrue/locales/cs'
import 'cronstrue/locales/de'
import 'cronstrue/locales/es'
import 'cronstrue/locales/fr'
import 'cronstrue/locales/he'
import 'cronstrue/locales/id'
import 'cronstrue/locales/it'
import 'cronstrue/locales/ja'
import 'cronstrue/locales/ko'
import 'cronstrue/locales/nl'
import 'cronstrue/locales/pl'
import 'cronstrue/locales/pt_BR'
import 'cronstrue/locales/ro'
import 'cronstrue/locales/ru'
import 'cronstrue/locales/tr'
import 'cronstrue/locales/uk'
import 'cronstrue/locales/vi'
import 'cronstrue/locales/zh_CN'
import 'cronstrue/locales/zh_TW'

import type { EngineSchedule } from '@/lib/engine/types'
import { serbianCyrillic } from '@/lib/schedules/cronstrue-sr'
import { cronstrueMacedonian } from '@/lib/schedules/cronstrue-mk'
import { cronstrueMalay } from '@/lib/schedules/cronstrue-ms'

type ScheduleTiming = Pick<EngineSchedule, 'enabled' | 'cron' | 'runAt' | 'timezone' | 'lastRunAt'> & Partial<Pick<EngineSchedule, 'everyWeeks' | 'weeksFrom'>>

// The `agent` namespace, as far as a routine's timing reads it.
export type ScheduleCopy = (
    key: `schedule.${'onceOn' | 'everyMinutes' | 'everyDay' | 'weekdays' | 'everyWeekday' | 'someDays' | 'monthly' | 'everyWeeksWeekday' | 'everyWeeks'}`,
    values?: Record<string, string | number>,
) => string

// Only the packs' languages are loaded: cronstrue/i18n would ship its 30 others to the browser.
const CRONSTRUE_LOCALES: Record<string, string> = { fr: 'fr', es: 'es', pt: 'pt_BR', de: 'de', tr: 'tr', ar: 'ar', zh: 'zh_CN', 'zh-TW': 'zh_TW', he: 'he', ko: 'ko', ro: 'ro', uk: 'uk', nl: 'nl', vi: 'vi', ja: 'ja', it: 'it', ru: 'ru', bg: 'bg', sr: 'sr', mk: 'mk', cs: 'cs', pl: 'pl', id: 'id', ms: 'ms' }

cronstrue.locales.sr = serbianCyrillic
cronstrue.locales.ms = cronstrueMalay
cronstrue.locales.mk = cronstrueMacedonian

export function humanCron(cron: string, locale = 'en'): string | null {
    try {
        return cronstrue.toString(cron, { throwExceptionOnParseError: true, verbose: false, locale: CRONSTRUE_LOCALES[locale] ?? 'en' })
    } catch {
        return null
    }
}

function clockTime(hour: number, minute: number, locale?: string): string {
    return formatDate(new Date(2026, 0, 1, hour, minute), locale, { hour: 'numeric', minute: '2-digit' })
}

function clockTimes(hours: string, minute: number, locale?: string): string | null {
    const list = hours.split(',').map(hour => (/^\d+$/.test(hour) ? Number(hour) : NaN))
    if (list.some(hour => Number.isNaN(hour) || hour > 23)) return null
    return list.map(hour => clockTime(hour, minute, locale)).join(', ')
}

// The days of a cron's list, Monday first.
function weekdayList(dayOfWeek: string, locale?: string): string {
    const listed = dayOfWeek.split(',').map(Number)
    return formatList(ROUTINE_WEEKDAYS.filter(day => listed.includes(day)).map(day => weekdayName(day, locale, 'short')), locale)
}

// "Every day at 8:15 AM" where cronstrue says "At 08:15 AM": covers the shapes coworkers write and
// falls back to cronstrue for the rest. Times are the cron's own, read in the routine's timezone.
export function routineFrequency(schedule: Pick<EngineSchedule, 'cron' | 'runAt'> & Partial<Pick<EngineSchedule, 'everyWeeks' | 'timezone'>>, t: ScheduleCopy, locale?: string): string {
    if (schedule.runAt) return t('schedule.onceOn', { date: formatDate(schedule.runAt, locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: validTimeZone(schedule.timezone) }) })
    if (!schedule.cron) return ''
    const everyWeeks = everyWeeksOf(schedule.everyWeeks)
    const fields = schedule.cron.trim().split(/\s+/)
    const [minute, hour, dayOfMonth, month, dayOfWeek] = fields
    const time = fields.length === 5 && /^\d+$/.test(minute) && Number(minute) < 60 ? clockTimes(hour, Number(minute), locale) : null
    const singleWeekday = time && month === '*' && dayOfMonth === '*' && /^[0-6]$/.test(dayOfWeek)
    if (everyWeeks) {
        if (singleWeekday) return t('schedule.everyWeeksWeekday', { count: everyWeeks, day: weekdayName(Number(dayOfWeek), locale), time })
        return t('schedule.everyWeeks', { count: everyWeeks, schedule: weeklyFrequency(schedule.cron, t, locale) })
    }
    return weeklyFrequency(schedule.cron, t, locale)
}

function weeklyFrequency(cron: string, t: ScheduleCopy, locale?: string): string {
    const fields = cron.trim().split(/\s+/)
    if (fields.length !== 5) return humanCron(cron, locale) ?? cron
    const [minute, hour, dayOfMonth, month, dayOfWeek] = fields
    const everyMinutes = minute.match(/^\*\/(\d+)$/)
    if (everyMinutes && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') return t('schedule.everyMinutes', { count: everyMinutes[1] })
    const time = /^\d+$/.test(minute) && Number(minute) < 60 ? clockTimes(hour, Number(minute), locale) : null
    if (time && month === '*') {
        if (dayOfMonth === '*' && dayOfWeek === '*') return t('schedule.everyDay', { time })
        if (dayOfMonth === '*' && dayOfWeek === '1-5') return t('schedule.weekdays', { time })
        if (dayOfMonth === '*' && /^[0-6]$/.test(dayOfWeek)) return t('schedule.everyWeekday', { day: weekdayName(Number(dayOfWeek), locale), time })
        if (dayOfMonth === '*' && /^[0-6](,[0-6])+$/.test(dayOfWeek)) return t('schedule.someDays', { days: weekdayList(dayOfWeek, locale), time })
        if (/^\d+$/.test(dayOfMonth) && dayOfWeek === '*') return t('schedule.monthly', { day: dayOfMonth, time })
    }
    return humanCron(cron, locale) ?? cron
}

// Mirrors nextRunAt in apps/engine/src/schedules/cron.ts: the engine never sends it over HTTP.
export function nextRunAt(schedule: ScheduleTiming, now: Date): string | null {
    if (!schedule.enabled) return null
    if (schedule.runAt) return schedule.lastRunAt ? null : schedule.runAt
    if (!schedule.cron) return null
    try {
        const cron = new Cron(schedule.cron, schedule.timezone ? { timezone: schedule.timezone } : undefined)
        const next = nextRunOnWeeks(from => cron.nextRun(from), now, schedule)
        return next ? next.toISOString() : null
    } catch {
        return null
    }
}
