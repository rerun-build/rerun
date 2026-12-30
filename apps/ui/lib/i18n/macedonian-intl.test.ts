import { getCountries } from 'libphonenumber-js/min'
import { createTranslator } from 'use-intl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { displayNames } from '@rerun/i18n/display-names'
import macedonianChat from '@rerun/i18n/messages/mk/chat.json'
import macedonianNames from '../../../../packages/i18n/src/macedonian-names.json'
import { withMacedonian } from '@rerun/i18n/macedonian-intl'

// Node knows Macedonian: what Chrome is given is held against it.
const chrome = withMacedonian(Intl)
const plain = (text: string) => text.replace(/[\u00a0\u202f\u2009]/g, ' ')

const ZONES = ['UTC', 'Europe/Skopje', 'America/New_York']
const MOMENTS = [new Date('2026-12-30T10:00:00Z'), new Date('2026-05-03T21:30:00Z'), new Date('2027-01-31T23:30:00Z')]
const DATE_OPTIONS: Intl.DateTimeFormatOptions[] = [{}, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }, { dateStyle: 'medium', timeStyle: 'short' }, { dateStyle: 'full', timeStyle: 'short' }, { dateStyle: 'long' }, { dateStyle: 'short' }, { day: 'numeric', month: 'long' }, { month: 'long', year: 'numeric' }, { month: 'short', day: 'numeric' }, { month: 'narrow' }, { dateStyle: 'short', timeStyle: 'short' }, { day: '2-digit', month: '2-digit' }, { day: 'numeric', month: 'numeric' }, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }, { day: '2-digit', month: '2-digit', year: 'numeric' }, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }, { day: '2-digit', month: '2-digit', year: '2-digit' }, { weekday: 'long' }, { weekday: 'narrow' }, { weekday: 'short', hour: '2-digit', minute: '2-digit' }, { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }, { hour: '2-digit', minute: '2-digit' }]
const UNIT_OPTIONS: Intl.NumberFormatOptions[] = ['second', 'minute', 'hour', 'day', 'byte', 'kilobyte', 'megabyte', 'gigabyte'].flatMap(unit => (['long', 'short', 'narrow'] as const).map(unitDisplay => ({ style: 'unit' as const, unit, unitDisplay })))
const NUMBER_OPTIONS: Intl.NumberFormatOptions[] = [{}, { maximumFractionDigits: 1 }, { style: 'percent' }, { style: 'currency', currency: 'USD' }, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }, { notation: 'compact' }, ...UNIT_OPTIONS]
const RELATIVE_UNITS = ['second', 'minute', 'hour', 'day', 'week', 'month', 'quarter', 'year'] as const

describe('Macedonian in a browser that lacks it', () => {
    it.each(DATE_OPTIONS)('writes a date with %o', options => {
        for (const timeZone of ZONES) {
            const asked = { timeZone, ...options }
            const written = MOMENTS.map(moment => plain(new chrome.DateTimeFormat('mk', asked).format(moment)))
            expect(written).toEqual(MOMENTS.map(moment => plain(new Intl.DateTimeFormat('mk', asked).format(moment))))
        }
    })

    it('writes a range of dates', () => {
        const options = { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' } as const
        for (const end of ['2026-12-31', '2027-01-03']) {
            const range = [new Date('2026-12-28'), new Date(end)] as const
            expect(plain(new chrome.DateTimeFormat('mk', options).formatRange(...range))).toBe(plain(new Intl.DateTimeFormat('mk', options).formatRange(...range)))
        }
    })

    it.each(NUMBER_OPTIONS)('writes a number with %o', options => {
        const values = [0, 1, 2, 5, 11, 21, 53, 1200, 12500.5, 2_500_000, 3_000_000_000]
        const written = values.map(value => plain(new chrome.NumberFormat('mk', options).format(value)))
        expect(written).toEqual(values.map(value => plain(new Intl.NumberFormat('mk', options).format(value))))
    })

    it.each(RELATIVE_UNITS)('says how long ago and how long until, by the %s', unit => {
        const values = [-21, -5, -2, -1, 0, 1, 2, 5, 11, 1200]
        for (const style of ['long', 'short', 'narrow'] as const) {
            for (const numeric of ['auto', 'always'] as const) {
                const written = values.map(value => plain(new chrome.RelativeTimeFormat('mk', { style, numeric }).format(value, unit)))
                expect(written).toEqual(values.map(value => plain(new Intl.RelativeTimeFormat('mk', { style, numeric }).format(value, unit))))
            }
        }
    })

    it('joins a list', () => {
        for (const type of ['conjunction', 'disjunction', 'unit'] as const) {
            for (const items of [['a'], ['a', 'b'], ['a', 'b', 'c']]) expect(new chrome.ListFormat('mk', { type, style: 'short' }).format(items)).toBe(new Intl.ListFormat('mk', { type, style: 'short' }).format(items))
        }
    })

    it('leaves every other language alone', () => {
        const options = { dateStyle: 'full', timeZone: 'UTC' } as const
        for (const locale of ['en', 'bg', 'ru']) expect(new chrome.DateTimeFormat(locale, options).format(MOMENTS[0])).toBe(new Intl.DateTimeFormat(locale, options).format(MOMENTS[0]))
        expect(new chrome.DateTimeFormat('mk')).toBeInstanceOf(Intl.DateTimeFormat)
    })
})

describe('the names of countries and languages in a browser that lacks Macedonian', () => {
    afterEach(() => vi.restoreAllMocks())

    const inChrome = (type: 'region' | 'language') => {
        vi.spyOn(Intl.DisplayNames, 'supportedLocalesOf').mockReturnValue([])
        return displayNames('mk', type)
    }

    it.each(['region', 'language'] as const)('names every %s as Node does', type => {
        const native = new Intl.DisplayNames(['mk'], { type })
        const codes = Object.keys(macedonianNames[type])
        const chromeNames = inChrome(type)
        expect(codes.map(code => chromeNames.of(code))).toEqual(codes.map(code => native.of(code)))
    })

    it('has a name for every country of the phone list', () => {
        expect(getCountries().filter(code => !(code in macedonianNames.region))).toEqual([])
    })

    it('answers in English for a code it does not name, and refuses one that is not a code', () => {
        const names = inChrome('language')
        expect(names.of('eo')).toBe('Esperanto')
        expect(() => names.of('not a code')).toThrow(RangeError)
    })
})

describe('Macedonian plurals', () => {
    it('keeps the singular for one person, not for 21', () => {
        const t = createTranslator({ locale: 'mk', messages: { chat: macedonianChat }, namespace: 'chat.message' })
        const notified = (count: number) => t('notified', { count, names: 'Ана' })
        expect([1, 2, 21].map(notified)).toEqual(['Ана доби известување', 'Ана добија известување', 'Ана добија известување'])
    })
})
