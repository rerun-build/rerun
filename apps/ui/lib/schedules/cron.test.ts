import { loadMessages } from '@rerun/i18n/messages'
import { createTranslator } from 'use-intl'
import { describe, expect, it } from 'vitest'

import { englishTranslator } from '@/lib/i18n/english-translator'
import { humanCron, nextRunAt, routineFrequency } from '@/lib/schedules/cron'

const english = englishTranslator('agent')
const french = createTranslator({ locale: 'fr', messages: await loadMessages('fr'), namespace: 'agent' })

const NOW = new Date('2026-09-30T10:00:00.000Z')
const RECURRING = { enabled: true, cron: '0 9 * * *', runAt: null, timezone: 'Europe/Paris', lastRunAt: null }

describe('nextRunAt', () => {
    it('reads the cron in its timezone', () => {
        expect(nextRunAt(RECURRING, NOW)).toBe('2026-10-01T07:00:00.000Z')
    })

    it('has no next run while paused', () => {
        expect(nextRunAt({ ...RECURRING, enabled: false }, NOW)).toBeNull()
    })

    it('returns the instant of a one-off that has not fired', () => {
        expect(nextRunAt({ ...RECURRING, cron: null, runAt: '2026-10-02T08:00:00.000Z' }, NOW)).toBe('2026-10-02T08:00:00.000Z')
    })

    it('has no next run once a one-off has fired', () => {
        expect(nextRunAt({ ...RECURRING, cron: null, runAt: '2026-09-29T08:00:00.000Z', lastRunAt: '2026-09-29T08:00:05.000Z' }, NOW)).toBeNull()
    })

    it('swallows an invalid expression', () => {
        expect(nextRunAt({ ...RECURRING, cron: 'not a cron' }, NOW)).toBeNull()
    })
})

describe('routineFrequency', () => {
    const cron = (expression: string) => routineFrequency({ cron: expression, runAt: null }, english)

    it('reads the daily, weekday, weekly and monthly shapes', () => {
        expect(cron('15 8 * * *')).toBe('Every day at 8:15 AM')
        expect(cron('15 12,16 * * *')).toBe('Every day at 12:15 PM, 4:15 PM')
        expect(cron('30 10 * * 1-5')).toBe('Weekdays at 10:30 AM')
        expect(cron('0 9 * * 1')).toBe('Every Monday at 9:00 AM')
        expect(cron('0 8 * * 0,1,3')).toBe('Mon, Wed, and Sun at 8:00 AM')
        expect(cron('0 6 1 * *')).toBe('Monthly on day 1 at 6:00 AM')
        expect(cron('*/15 * * * *')).toBe('Every 15 minutes')
    })

    it('falls back to cronstrue for the other shapes', () => {
        expect(cron('0 9-17 * * *')).toBe('Every hour, between 09:00 AM and 05:00 PM')
        expect(cron('not a cron')).toBe('not a cron')
    })

    it('reads a one-off as its date', () => {
        expect(routineFrequency({ cron: null, runAt: '2026-10-24T11:00:00.000Z' }, english)).toMatch(/^Once, Oct 24, /)
        expect(routineFrequency({ cron: null, runAt: '2026-10-24T11:00:00.000Z', timezone: 'Asia/Tokyo' }, english)).toBe('Once, Oct 24, 8:00 PM')
        expect(routineFrequency({ cron: null, runAt: '2026-10-24T11:00:00.000Z', timezone: 'Not/AZone' }, english)).toMatch(/^Once, Oct 24, /)
    })
})

describe('in the reader\'s language', () => {
    it('reads the same shapes in French, cronstrue included', () => {
        const cron = (expression: string) => routineFrequency({ cron: expression, runAt: null }, french, 'fr')
        expect(cron('15 8 * * *')).toBe('Tous les jours à 8:15')
        expect(cron('0 9 * * 1')).toBe('Chaque lundi à 9:00')
        expect(cron('30 10 * * 1-5')).toBe('En semaine à 10:30')
        expect(cron('0 9-17 * * *')).toBe('Toutes les heures, de 09:00 à 17:00')
        expect(humanCron('0 9 * * *', 'es')).toBe('A las 09:00')
        expect(humanCron('0 9 * * *', 'pt')).toBe('Às 09:00')
        expect(humanCron('0 9 * * *', 'de')).toBe('Um 09:00')
        expect(humanCron('0 9 * * *', 'tr')).toBe('Saat 09:00')
        expect(humanCron('0 9 * * *', 'zh')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'zh-TW')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'zh-TW')).not.toBe(humanCron('0 9 * * *', 'zh'))
        expect(humanCron('0 9 * * *', 'ar')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'he')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'ko')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'ko')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'ro')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'ro')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'uk')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'uk')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'nl')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'nl')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'vi')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'vi')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'ja')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'ja')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'it')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'it')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'ru')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'ru')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'bg')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'bg')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'cs')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'cs')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * *', 'pl')).toMatch(/09:00/)
        expect(humanCron('0 9 * * *', 'pl')).not.toBe(humanCron('0 9 * * *', 'en'))
        expect(humanCron('0 9 * * 1-5', 'id')).toBe('Pada 09:00, Senin sampai Jumat')
    })

    it('writes Serbian in Cyrillic, its days and months declined', () => {
        const serbian = (expression: string) => humanCron(expression, 'sr')
        expect(serbian('0 9 * * *')).toBe('У 09:00')
        expect(serbian('0 9-17 * * 1-5')).toBe('Сваког сата, између 09:00 и 17:00, од понедељка до петка')
        expect(serbian('*/2 * * * *')).toBe('Свака 2 минута')
        expect(serbian('*/15 * * * *')).toBe('Сваких 15 минута')
        expect(serbian('0 9 * * 1,3')).toBe('У 09:00, само у понедељак и среду')
        expect(serbian('30 8 * * 1#2')).toBe('У 08:30, у други понедељак у месецу')
        expect(serbian('30 8 * * 3#2')).toBe('У 08:30, у другу среду у месецу')
        expect(serbian('0 9 1,15 * *')).toBe('У 09:00, 1. и 15. дана у месецу')
        expect(serbian('0 9 * 3-6 *')).toBe('У 09:00, од марта до јуна')
        expect(serbian('0 9 1 1 *')).toBe('У 09:00, 1. дана у месецу, само у јануару')
    })

    it('reads every shape in Macedonian, which cronstrue does not ship', () => {
        const shapes = {
            '0 9 * * *': 'Во 09:00',
            '0 9,12,17 * * *': 'Во 09:00, 12:00 и 17:00',
            '0 9-17 * * 1-5': 'Секој час, од 09:00 до 17:00, од понеделник до петок',
            '*/10 9-17 * * *': 'На секои 10 минути, од 09:00 до 17:59',
            '30 */2 * * *': '30 минути по полн час, на секои 2 часа',
            '0 9 * * 1#2': 'Во 09:00, во вториот понеделник во месецот',
            '0 9 * * 3#1': 'Во 09:00, во првата среда во месецот',
            '0 9 * * 6L': 'Во 09:00, во последната сабота во месецот',
            '0 9 L * *': 'Во 09:00, во последниот ден од месецот',
            '0 9 1,15 * *': 'Во 09:00, на 1 и 15 во месецот',
            '0 9 1 1,6 *': 'Во 09:00, на 1 во месецот, во јануари и јуни',
            '0 9 1 */3 *': 'Во 09:00, на 1 во месецот, на секои 3 месеци',
            '0 9 */2 * *': 'Во 09:00, на секои 2 дена',
        }
        expect(Object.fromEntries(Object.keys(shapes).map(expression => [expression, humanCron(expression, 'mk')]))).toEqual(shapes)
    })

    it('has its own Malay for the shapes the pack does not cover', () => {
        expect(humanCron('0 9 * * *', 'ms')).toBe('Pada 09:00 PG')
        expect(humanCron('0 9-17 * * 1-5', 'ms')).toBe('Setiap jam, dari 09:00 PG hingga 05:00 PTG, Isnin hingga Jumaat')
        expect(humanCron('*/10 9-11 * * *', 'ms')).toBe('Setiap 10 minit, dari 09:00 PG hingga 11:59 PG')
        expect(humanCron('30 */2 * * *', 'ms')).toBe('Pada minit ke-30 setiap jam, setiap 2 jam')
        expect(humanCron('0 9 1,15 * *', 'ms')).toBe('Pada 09:00 PG, pada 1 dan 15 hari bulan')
        expect(humanCron('0 9 L * *', 'ms')).toBe('Pada 09:00 PG, pada hari terakhir setiap bulan')
        expect(humanCron('0 14 * * 1#2', 'ms')).toBe('Pada 02:00 PTG, pada Isnin kedua setiap bulan')
        expect(humanCron('0 9 1 1-3 *', 'ms')).toBe('Pada 09:00 PG, pada 1 hari bulan, Januari hingga Mac')
        expect(humanCron('0 9 1 */3 *', 'ms')).toBe('Pada 09:00 PG, pada 1 hari bulan, setiap 3 bulan')
    })

    it('keeps cronstrue in English for a language without a pack', () => {
        expect(humanCron('0 9 * * *', 'en-XA')).toBe('At 09:00 AM')
    })
})

describe('a routine every N weeks', () => {
    const FORTNIGHT = { ...RECURRING, cron: '0 9 * * 1', everyWeeks: 2, weeksFrom: '2026-10-19' }

    it('reads the next run on one of its weeks, as the engine does', () => {
        expect(nextRunAt(FORTNIGHT, NOW)).toBe('2026-10-19T07:00:00.000Z')
        expect(nextRunAt(FORTNIGHT, new Date('2026-10-19T08:00:00.000Z'))).toBe('2026-11-02T08:00:00.000Z')
    })

    it('puts the cadence in words', () => {
        expect(routineFrequency(FORTNIGHT, english)).toBe('Every other Monday at 9:00 AM')
        expect(routineFrequency({ ...FORTNIGHT, everyWeeks: 3 }, english)).toBe('Every 3 weeks on Monday at 9:00 AM')
        expect(routineFrequency({ ...FORTNIGHT, cron: '0 9 * * 1,4' }, english)).toBe('Every other week: Mon and Thu at 9:00 AM')
        expect(routineFrequency(FORTNIGHT, french, 'fr')).toMatch(/lundi/)
    })

    it('reads a routine of every week as before', () => {
        expect(routineFrequency({ ...FORTNIGHT, everyWeeks: null }, english)).toBe('Every Monday at 9:00 AM')
    })
})
