export const flat = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase()
const bare = (text: string): string => flat(text).replace(/[^\p{L}\p{N}]/gu, '')

const AMOUNT = /^\p{Sc}?([+-]?)\p{Sc}?([\d.,]+)[\p{Sc}%]?$/u
const DOT_DECIMAL = /^(?:\d*|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
const COMMA_DECIMAL = /^(?:\d*|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/
// Past this many digits it is a reference, which a number would round.
const MAX_DIGITS = 15

// The numbers a text can be read as: "1,234" is a thousand and more in one country, one and a bit in another.
// None for a date or a phone number, whose groups are not those of a number.
function numbersIn(text: string): number[] {
    const [, sign, digits] = AMOUNT.exec(text.replace(/\s/g, '').replace('−', '-')) ?? []
    if (!digits || !/\d/.test(digits) || digits.length > MAX_DIGITS) return []
    const read = [DOT_DECIMAL.test(digits) ? digits.replaceAll(',', '') : null, COMMA_DECIMAL.test(digits) ? digits.replaceAll('.', '').replace(',', '.') : null]
    return read.flatMap(number => (number === null ? [] : [Number(`${sign}${number}`)]))
}

// A field may lay out what it is given (a phone number, a price): the same value all the same. Two numbers are
// compared as numbers only: 1.5 is not 15, nor -5 what 5 is.
export function holdsValue(held: string, value: string): boolean {
    if (flat(held) === flat(value)) return true
    const [shown, wanted] = [numbersIn(held), numbersIn(value)]
    if (shown.length > 0 && wanted.length > 0) return shown.some(number => wanted.includes(number))
    return bare(value) !== '' && bare(held) === bare(value)
}
