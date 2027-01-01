import { describe, expect, it } from 'vitest'
import { isoDay, readDay, readMonth, sameDay } from './dates.js'

const june12 = { year: 2027, month: 6, day: 12 }

describe('readDay', () => {
    it.each([
        ['2027-06-12', 'en'],
        ['Jun 12, 2027', 'en'],
        ['Saturday, June 12th, 2027', 'en'],
        ['12 juin 2027', 'fr'],
        ['12. Juni 2027', 'de'],
        ['12 июня 2027 г.', 'ru'],
        ['2027年6月12日', 'ja'],
        ['June 12, 2027', 'fr'],
        ['12/06/2027', 'fr'],
        ['6/12/2027', 'en-US'],
        ['12.06.27', 'de'],
    ])('reads %s on a page in %s', (text, language) => {
        expect(readDay(text, language)).toEqual(june12)
    })

    it('goes by the format the field shows before the language of the page', () => {
        expect(readDay('12/06/2027', 'en-US', 'DD/MM/YYYY')).toEqual(june12)
        expect(readDay('06/12/2027', 'fr', 'MM/DD/YYYY')).toEqual(june12)
    })

    it('knows the day when only one reading is a date', () => {
        expect(readDay('25/06/2027', 'en-US')).toEqual({ year: 2027, month: 6, day: 25 })
    })

    it.each(['Team', '', '12', 'June 2027', '2027-02-30', 'Room 12, June'])('reads no day in %j', text => {
        expect(readDay(text, 'en')).toBeNull()
    })

    it('falls back on English for a language it does not know', () => {
        expect(readDay('Jun 12, 2027', 'not a language')).toEqual(june12)
    })
})

describe('readMonth', () => {
    it.each([
        ['‹ June 2027 › Mo Tu We', 'en'],
        ['juin 2027 lun mar mer', 'fr'],
        ['2027 Juni', 'de'],
        ['2027年6月', 'ja'],
        ['2027/06', 'en'],
    ])('reads the month of %s', (text, language) => {
        expect(readMonth(text, language)).toEqual({ year: 2027, month: 6 })
    })

    it('does not take a weekday for a month', () => {
        expect(readMonth('lun mar mer', 'fr')).toBeNull()
    })
})

it('compares and writes a day', () => {
    expect(sameDay(june12, { ...june12 })).toBe(true)
    expect(sameDay(june12, null)).toBe(false)
    expect(isoDay({ year: 2027, month: 6, day: 2 })).toBe('2027-06-02')
})
