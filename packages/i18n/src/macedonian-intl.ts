// Chrome, and every browser built on it, ships no Macedonian: asked for `mk`, `Intl` answers in English
// or with bare patterns ("M12 30, Wed"), where Node, Safari and Firefox write "сре., 30 дек.". There, `mk`
// borrows the languages Chrome has that write the same way: Russian for the shape of a date and for a
// list, Serbian for a number. Only the words are Macedonian ones. Nothing else changes: another locale,
// or a runtime that knows Macedonian, keeps its own `Intl`.

type Constructors = Pick<typeof Intl, 'DateTimeFormat' | 'NumberFormat' | 'RelativeTimeFormat' | 'ListFormat'>
type Width = 'long' | 'short' | 'narrow'
type RelativeUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year'
type DatePart = Intl.DateTimeFormatPart & { source?: 'startRange' | 'endRange' | 'shared' }

export const MACEDONIAN_MONTHS = ['јануари', 'февруари', 'март', 'април', 'мај', 'јуни', 'јули', 'август', 'септември', 'октомври', 'ноември', 'декември']
export const MACEDONIAN_WEEKDAYS = ['недела', 'понеделник', 'вторник', 'среда', 'четврток', 'петок', 'сабота']

const MONTHS: Record<Width, readonly string[]> = {
    long: MACEDONIAN_MONTHS,
    short: ['јан.', 'фев.', 'мар.', 'апр.', 'мај', 'јун.', 'јул.', 'авг.', 'сеп.', 'окт.', 'ное.', 'дек.'],
    narrow: ['ј', 'ф', 'м', 'а', 'м', 'ј', 'ј', 'а', 'с', 'о', 'н', 'д'],
}

const WEEKDAYS: Record<Width, readonly string[]> = {
    long: MACEDONIAN_WEEKDAYS,
    short: ['нед.', 'пон.', 'вто.', 'сре.', 'чет.', 'пет.', 'саб.'],
    narrow: ['н', 'п', 'в', 'с', 'ч', 'п', 'с'],
}
const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const UNITS: Partial<Record<string, Record<Width, readonly [one: string, other: string]>>> = {
    second: { long: ['секунда', 'секунди'], short: ['сек.', 'сек.'], narrow: ['с.', 'с.'] },
    minute: { long: ['минута', 'минути'], short: ['мин.', 'мин.'], narrow: ['м.', 'м.'] },
    hour: { long: ['час', 'часа'], short: ['ч.', 'ч.'], narrow: ['ч.', 'ч.'] },
    day: { long: ['ден', 'дена'], short: ['ден', 'дена'], narrow: ['д.', 'д.'] },
    byte: { long: ['бајт', 'бајти'], short: ['бајт', 'бајти'], narrow: ['B', 'B'] },
    kilobyte: { long: ['килобајт', 'килобајти'], short: ['kB', 'kB'], narrow: ['kB', 'kB'] },
    megabyte: { long: ['мегабајт', 'мегабајти'], short: ['MB', 'MB'], narrow: ['MB', 'MB'] },
    gigabyte: { long: ['гигабајт', 'гигабајти'], short: ['GB', 'GB'], narrow: ['GB', 'GB'] },
}

const COMPACT: Partial<Record<string, string>> = { 'хиљ.': 'илј.', 'млрд.': 'милј.' }

const RELATIVE_UNITS: Record<RelativeUnit, { long: readonly [string, string]; short?: readonly [string, string] }> = {
    second: { long: ['секунда', 'секунди'], short: ['сек.', 'сек.'] },
    minute: { long: ['минута', 'минути'], short: ['мин.', 'мин.'] },
    hour: { long: ['час', 'часа'] },
    day: { long: ['ден', 'дена'] },
    week: { long: ['седмица', 'седмици'] },
    month: { long: ['месец', 'месеци'] },
    quarter: { long: ['тримесечје', 'тримесечја'], short: ['тримес.', 'тримес.'] },
    year: { long: ['година', 'години'], short: ['год.', 'год.'] },
}

const NEAR: Record<RelativeUnit, Partial<Record<string, string>>> = {
    second: { '0': 'сега' },
    minute: { '0': 'оваа минута' },
    hour: { '0': 'овој час' },
    day: { '-2': 'завчера', '-1': 'вчера', '0': 'денес', '1': 'утре', '2': 'задутре' },
    week: { '-1': 'минатата седмица', '0': 'оваа седмица', '1': 'следната седмица' },
    month: { '-1': 'минатиот месец', '0': 'овој месец', '1': 'следниот месец' },
    quarter: { '-1': 'последното тримесечје', '0': 'ова тримесечје', '1': 'следното тримесечје' },
    year: { '-1': 'лани', '0': 'оваа година', '1': 'догодина' },
}
const NEAR_YEAR_SHORT: Partial<Record<string, string>> = { '-1': 'минатата год.', '0': 'оваа год.', '1': 'следната год.' }

const DATE_FIELDS = ['weekday', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits', 'dateStyle', 'timeStyle'] as const
const DAY = { year: 'numeric', month: 'numeric', day: 'numeric' } as const
const TIME = { hour: 'numeric', minute: '2-digit', second: '2-digit' } as const

function isMacedonian(locales: unknown): boolean {
    const first: unknown = Array.isArray(locales) ? locales[0] : locales
    return typeof first === 'string' && /^mk(-|$)/i.test(first)
}

const textOf = (parts: readonly { value: string }[]) => parts.map(part => part.value).join('')
const pluralIndex = (value: number) => (new Intl.PluralRules('mk').select(value) === 'one' ? 0 : 1)

function redefine<T extends object>(target: T, methods: Partial<Record<keyof T, unknown>>): T {
    for (const [name, value] of Object.entries(methods)) Object.defineProperty(target, name, { value, configurable: true })
    return target
}

function dates(native: Constructors, options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormat {
    const carrier = new native.DateTimeFormat('ru', options)
    const carrierParts = carrier.formatToParts.bind(carrier)
    const carrierRangeParts = carrier.formatRangeToParts.bind(carrier)
    const calendar = new native.DateTimeFormat('en-US', { timeZone: options.timeZone, month: 'numeric', weekday: 'short' })
    const styleWidth: Width = options.dateStyle === 'full' || options.dateStyle === 'long' ? 'long' : 'short'
    const monthWidth: Width = options.month === 'long' || options.month === 'narrow' ? options.month : styleWidth
    const weekdayWidth: Width = options.weekday ?? 'long'
    // Russian pads "03.05.2026", Macedonian writes "3.5.2026" unless two digits are asked for.
    const paddedMonth = options.month === '2-digit'
    const paddedDay = options.day === '2-digit' && options.year !== undefined

    const translated = (parts: readonly DatePart[], dateOf: (part: DatePart) => Date | number | undefined): DatePart[] => {
        const spelled = parts.some(part => part.type === 'month' && !/\d/.test(part.value))
        return parts.flatMap((part, index) => translatedPart(part, parts[index + 1], spelled, dateOf(part)))
    }
    const translatedPart = (part: DatePart, next: DatePart | undefined, spelled: boolean, date: Date | number | undefined): DatePart | DatePart[] => {
        const inEnglish = (type: 'month' | 'weekday') => calendar.formatToParts(date).find(found => found.type === type)?.value ?? ''
        if (part.type === 'month' && spelled) return { ...part, value: MONTHS[monthWidth][Number(inEnglish('month')) - 1] }
        if ((part.type === 'month' && !paddedMonth) || (part.type === 'day' && !spelled && next?.value === '.' && !paddedDay)) return { ...part, value: part.value.replace(/^0/, '') }
        if (part.type === 'weekday') return { ...part, value: WEEKDAYS[weekdayWidth][ENGLISH_WEEKDAYS.indexOf(inEnglish('weekday'))] }
        if (part.type === 'dayPeriod') return { ...part, value: part.value === 'AM' ? 'претпл.' : 'попл.' }
        if (part.type === 'year' && !next?.value.includes('г.')) return [part, { ...part, type: 'literal', value: ' г.' }]
        if (part.type !== 'literal') return part
        if (spelled && next?.type === 'hour' && /[,в]/.test(part.value)) return { ...part, value: part.value.includes('г.') ? ' г., во ' : ', во ' }
        return { ...part, value: part.value.replace(/^–$/, '\u2009–\u2009') }
    }

    const formatToParts = (date?: Date | number) => translated(carrierParts(date), () => date)
    const formatRangeToParts = (start: Date | number, end: Date | number) => translated(carrierRangeParts(start, end), part => (part.source === 'endRange' ? end : start))
    return redefine(carrier, {
        formatToParts,
        formatRangeToParts,
        format: (date?: Date | number) => textOf(formatToParts(date)),
        formatRange: (start: Date | number, end: Date | number) => textOf(formatRangeToParts(start, end)),
    })
}

function numbers(native: Constructors, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
    // Serbian writes 12%, Macedonian 12 % as German does.
    if (options.style === 'percent') return new native.NumberFormat('de', options)
    const unit = options.style === 'unit' ? UNITS[options.unit ?? ''] : undefined
    if (!unit && options.notation !== 'compact') return new native.NumberFormat('sr', options)
    const carrier = new native.NumberFormat('sr', unit ? { ...options, unitDisplay: 'short' } : options)
    const carrierParts = carrier.formatToParts.bind(carrier)
    const formatToParts = (value: number) =>
        carrierParts(value).map(part => {
            if (part.type === 'unit' && unit) return { ...part, value: unit[options.unitDisplay ?? 'short'][pluralIndex(value)] }
            return part.type === 'compact' ? { ...part, value: COMPACT[part.value] ?? part.value } : part
        })
    return redefine(carrier, { formatToParts, format: (value: number) => textOf(formatToParts(value)) })
}

function relativeTimes(native: Constructors, options: Intl.RelativeTimeFormatOptions = {}): Intl.RelativeTimeFormat {
    const style = options.style === 'short' || options.style === 'narrow' ? 'short' : 'long'
    const amount = new native.NumberFormat('sr')
    const format = (value: number, given: Intl.RelativeTimeFormatUnit) => {
        const unit = given.replace(/s$/, '') as RelativeUnit
        const words = unit === 'year' && style === 'short' ? NEAR_YEAR_SHORT : NEAR[unit]
        const near = options.numeric === 'auto' ? words[String(value)] : undefined
        if (near) return near
        const names = (style === 'short' && RELATIVE_UNITS[unit].short) || RELATIVE_UNITS[unit].long
        const past = value < 0 || Object.is(value, -0)
        return `${past ? 'пред' : 'за'} ${amount.format(Math.abs(value))} ${names[pluralIndex(Math.abs(value))]}`
    }
    return redefine(new native.RelativeTimeFormat('ru', options), { format })
}

function lists(native: Constructors, options: Intl.ListFormatOptions = {}): Intl.ListFormat {
    return new native.ListFormat('ru', { ...options, type: options.type === 'disjunction' ? 'disjunction' : 'conjunction', style: 'long' })
}

function answering<T extends object, O>(constructor: T, macedonian: (options?: O) => object): T {
    const native = constructor as unknown as new (locales?: unknown, options?: unknown) => object
    return new Proxy(constructor, {
        construct: (_, [locales, options], newTarget) => (isMacedonian(locales) ? macedonian(options) : Reflect.construct(native, [locales, options], newTarget)),
        apply: (_, __, [locales, options]) => (isMacedonian(locales) ? macedonian(options) : new native(locales, options)),
    })
}

/** The constructors of `Intl` with Macedonian in them, every other locale left to `native`. */
export function withMacedonian(native: Constructors): Constructors {
    return {
        DateTimeFormat: answering(native.DateTimeFormat, (options?: Intl.DateTimeFormatOptions) => dates(native, options)),
        NumberFormat: answering(native.NumberFormat, (options?: Intl.NumberFormatOptions) => numbers(native, options)),
        RelativeTimeFormat: answering(native.RelativeTimeFormat, (options?: Intl.RelativeTimeFormatOptions) => relativeTimes(native, options)),
        ListFormat: answering(native.ListFormat, (options?: Intl.ListFormatOptions) => lists(native, options)),
    }
}

/** Puts Macedonian in the `Intl` of a browser that lacks it. To call before the first render. */
export function installMacedonianIntl(): void {
    if (new Intl.DateTimeFormat('mk', { month: 'long', timeZone: 'UTC' }).format(0) === MONTHS.long[0]) return
    const { DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat } = Intl
    const patched = withMacedonian({ DateTimeFormat, NumberFormat, RelativeTimeFormat, ListFormat })
    Object.assign(Intl, patched)

    // These read the browser's own data, never the constructors above.
    const dateMethods = { toLocaleString: { ...DAY, ...TIME }, toLocaleDateString: DAY, toLocaleTimeString: TIME }
    for (const [name, defaults] of Object.entries(dateMethods) as [keyof typeof dateMethods, Intl.DateTimeFormatOptions][]) {
        const own = Date.prototype[name]
        Date.prototype[name] = function (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
            if (!isMacedonian(locales)) return own.call(this, locales, options)
            const asked = DATE_FIELDS.some(field => options?.[field] !== undefined)
            return new patched.DateTimeFormat('mk', asked ? options : { ...defaults, ...options }).format(this)
        }
    }
    const ownNumber = Number.prototype.toLocaleString
    Number.prototype.toLocaleString = function (this: number, locales?: Intl.LocalesArgument, options?: Intl.NumberFormatOptions) {
        return isMacedonian(locales) ? new patched.NumberFormat('mk', options).format(Number(this)) : ownNumber.call(this, locales, options)
    }
}
