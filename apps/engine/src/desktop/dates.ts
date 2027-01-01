export type Day = { year: number; month: number; day: number }

const plain = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '')
const wordsOf = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const knownMonths = new Map<string, Map<string, number>>()

function formatter(language: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    try {
        return new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' })
    } catch {
        return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' })
    }
}

// A month alone and beside a day: Russian or Polish write them differently.
function monthsOf(language: string): Map<string, number> {
    const known = knownMonths.get(language)
    if (known) return known
    const months = new Map<string, number>()
    for (const name of [language, 'en']) {
        for (const options of [{ month: 'long' }, { month: 'short' }, { day: 'numeric', month: 'long' }, { day: 'numeric', month: 'short' }] as const) {
            const format = formatter(name, options)
            for (let month = 1; month <= 12; month++) {
                const written = format.formatToParts(Date.UTC(2027, month - 1, 1)).find(part => part.type === 'month')?.value ?? ''
                const word = plain(written).trim()
                if (/\p{L}/u.test(word) && !months.has(word)) months.set(word, month)
            }
        }
    }
    knownMonths.set(language, months)
    return months
}

function monthOf(word: string, language: string): number | null {
    const months = monthsOf(language)
    const exact = months.get(word)
    if (exact) return exact
    if (word.length < 3 || !/^\p{L}+$/u.test(word)) return null
    const begun = new Set([...months].filter(([name]) => name.startsWith(word)).map(([, month]) => month))
    return begun.size === 1 ? [...begun][0]! : null
}

function real(year: number, month: number, day: number): Day | null {
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? { year, month, day } : null
}

// 03/04/2027 is in March or in April: the field says so when it shows its format, the page's language otherwise.
function dayComesFirst(language: string, placeholder: string): boolean {
    if (/^\s*m/i.test(placeholder)) return false
    if (/^\s*[djtg]/i.test(placeholder)) return true
    const parts = formatter(language, { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(0).map(part => part.type)
    return parts.indexOf('day') < parts.indexOf('month')
}

export function readDay(text: string, language: string, placeholder = ''): Day | null {
    const yearFirst = text.match(/(?<!\d)(\d{4})\D{1,2}(\d{1,2})\D{1,2}(\d{1,2})(?!\d)/)
    if (yearFirst) return real(Number(yearFirst[1]), Number(yearFirst[2]), Number(yearFirst[3]))
    const numeric = text.match(/(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/)
    if (numeric) {
        const [first, second, written] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])]
        const year = written < 100 ? 2000 + written : written
        const dayFirst = first > 12 || (second <= 12 && dayComesFirst(language, placeholder))
        return dayFirst ? real(year, second, first) : real(year, first, second)
    }
    const words = wordsOf(text)
    const month = words.map(word => monthOf(word, language)).find(found => found !== null)
    const year = words.find(word => /^\d{4}$/.test(word))
    const day = words.map(word => word.match(/^(\d{1,2})\p{L}{0,3}$/u)?.[1]).find(Boolean)
    return month && year && day ? real(Number(year), month, Number(day)) : null
}

// The month a calendar shows: its name right beside a year, never a weekday that reads like one ("Mar").
export function readMonth(text: string, language: string): { year: number; month: number } | null {
    const words = wordsOf(text)
    for (const [index, word] of words.entries()) {
        if (!/^\d{4}$/.test(word)) continue
        for (const beside of [words[index - 1], words[index + 1]]) {
            const month = beside === undefined ? null : monthOf(beside, language)
            if (month) return { year: Number(word), month }
        }
    }
    const numeric = text.match(/(?<!\d)(\d{4})\s?[年년/.-]\s?(\d{1,2})(?!\d)/)
    return numeric && Number(numeric[2]) >= 1 && Number(numeric[2]) <= 12 ? { year: Number(numeric[1]), month: Number(numeric[2]) } : null
}

export const sameDay = (a: Day | null, b: Day | null): boolean => !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day
export const isoDay = ({ year, month, day }: Day): string => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
