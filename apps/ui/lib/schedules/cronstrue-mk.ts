import { MACEDONIAN_MONTHS, MACEDONIAN_WEEKDAYS } from '@rerun/i18n/macedonian-intl'
import type { Locale } from 'cronstrue/dist/i18n/locale'

// Sunday first, as in a cron: Sunday, Wednesday and Saturday are feminine in Macedonian.
const FEMININE_DAYS = [0, 3, 6]

const forDay = (day: string | undefined, masculine: string, feminine: string) => (FEMININE_DAYS.includes(Number(day)) ? feminine : masculine)

// 1 and 21 take the singular, 11 and a list ("15,45") the plural.
const counted = (count: string | undefined, singular: string, plural: string) => (/^(\d*[02-9])?1$/.test(count ?? '') ? singular : plural)

// cronstrue has no Macedonian: without this one, the schedules our own `agent.schedule.*` strings do not
// cover would read in English.
export const cronstrueMacedonian: Locale = {
    use24HourTimeFormatByDefault: () => true,
    anErrorOccuredWhenGeneratingTheExpressionD: () => 'Описот на распоредот не може да се состави. Провери ја синтаксата на cron изразот.',
    at: () => 'Во',
    atSpace: () => 'Во ',
    atX0: () => 'во %s',
    betweenX0AndX1: () => 'од %s до %s',
    spaceAnd: () => ' и',
    everySecond: () => 'секоја секунда',
    everyX0Seconds: count => `на секои %s ${counted(count, 'секунда', 'секунди')}`,
    secondsX0ThroughX1PastTheMinute: () => 'од %s до %s секунди по полна минута',
    atX0SecondsPastTheMinute: count => `%s ${counted(count, 'секунда', 'секунди')} по полна минута`,
    atX0SecondsPastTheMinuteGt20: () => null,
    everyMinute: () => 'секоја минута',
    everyX0Minutes: count => `на секои %s ${counted(count, 'минута', 'минути')}`,
    everyMinuteBetweenX0AndX1: () => 'секоја минута од %s до %s',
    minutesX0ThroughX1PastTheHour: () => 'од %s до %s минути по полн час',
    atX0MinutesPastTheHour: count => `%s ${counted(count, 'минута', 'минути')} по полн час`,
    atX0MinutesPastTheHourGt20: () => null,
    onTheHour: () => 'на полн час',
    everyHour: () => 'секој час',
    everyX0Hours: count => `на секои %s ${counted(count, 'час', 'часа')}`,
    commaEveryDay: () => ', секој ден',
    commaEveryX0Days: count => `, на секои %s ${counted(count, 'ден', 'дена')}`,
    commaEveryX0DaysOfTheWeek: count => `, на секои %s ${counted(count, 'ден', 'дена')} во неделата`,
    commaX0ThroughX1: () => ', од %s до %s',
    commaAndX0ThroughX1: () => ' и од %s до %s',
    commaMonthX0ThroughMonthX1: () => null,
    commaYearX0ThroughYearX1: () => null,
    first: day => forDay(day, 'првиот', 'првата'),
    second: day => forDay(day, 'вториот', 'втората'),
    third: day => forDay(day, 'третиот', 'третата'),
    fourth: day => forDay(day, 'четвртиот', 'четвртата'),
    fifth: day => forDay(day, 'петтиот', 'петтата'),
    commaOnThe: () => ', во',
    spaceX0OfTheMonth: () => ' %s во месецот',
    lastDay: () => 'последниот ден',
    commaOnTheLastX0OfTheMonth: day => `, во ${forDay(day, 'последниот', 'последната')} %s во месецот`,
    commaOnlyOnX0: () => ', во %s',
    commaAndOnX0: () => ' и во %s',
    commaEveryX0Months: count => `, на секои %s ${counted(count, 'месец', 'месеци')}`,
    commaOnlyInX0: () => ', во %s',
    commaOnTheLastDayOfTheMonth: () => ', во последниот ден од месецот',
    commaOnTheLastWeekdayOfTheMonth: () => ', во последниот работен ден од месецот',
    commaDaysBeforeTheLastDayOfTheMonth: count => `, %s ${counted(count, 'ден', 'дена')} пред последниот ден од месецот`,
    firstWeekday: () => 'првиот работен ден',
    weekdayNearestDayX0: () => 'работниот ден најблизок до %s',
    commaOnTheX0OfTheMonth: () => ', во %s во месецот',
    commaBetweenDayX0AndX1OfTheMonth: () => ', од %s до %s во месецот',
    commaOnDayX0OfTheMonth: () => ', на %s во месецот',
    commaEveryX0Years: count => `, на секои %s ${counted(count, 'година', 'години')}`,
    commaStartingX0: () => ', почнувајќи %s',
    daysOfTheWeek: () => MACEDONIAN_WEEKDAYS,
    monthsOfTheYear: () => MACEDONIAN_MONTHS,
}
