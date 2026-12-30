import cronstrue from 'cronstrue'

// cronstrue has Serbian in the Latin alphabet only, with its days and months undeclined ("od Ponedeljak
// do Petak"): the pack is in Cyrillic, so these are its phrases, each noun in the case its sentence asks.
type CronstrueLocale = (typeof cronstrue.locales)[string]

const plurals = new Intl.PluralRules('sr')

function every(count: string | undefined, { few, one, other }: { one: string; few: string; other: string }): string {
    const category = plurals.select(Number(count))
    if (category === 'few') return few
    return category === 'one' ? one : other
}

const everyMinutes = { one: 'сваких %s минут', few: 'свака %s минута', other: 'сваких %s минута' }
const everySeconds = { one: 'сваких %s секунду', few: 'сваке %s секунде', other: 'сваких %s секунди' }
const everyHours = { one: 'сваких %s сат', few: 'свака %s сата', other: 'сваких %s сати' }
const everyDays = { one: 'сваких %s дан', few: 'свака %s дана', other: 'сваких %s дана' }
const everyMonths = { one: 'сваких %s месец', few: 'свака %s месеца', other: 'сваких %s месеци' }
const everyYears = { one: 'сваких %s годину', few: 'сваке %s године', other: 'сваких %s година' }

// "у среду", "у недељу", "у суботу": the feminine days, as cron numbers them.
const FEMININE_DAYS = ['0', '3', '6', '7']
const forDay = (day: string | undefined, masculine: string, feminine: string) => (day && FEMININE_DAYS.includes(day) ? feminine : masculine)

const DAYS = ['недељу', 'понедељак', 'уторак', 'среду', 'четвртак', 'петак', 'суботу']
const DAYS_IN_RANGE = ['недеље', 'понедељка', 'уторка', 'среде', 'четвртка', 'петка', 'суботе']
const MONTHS = ['јануару', 'фебруару', 'марту', 'априлу', 'мају', 'јуну', 'јулу', 'августу', 'септембру', 'октобру', 'новембру', 'децембру']
const MONTHS_IN_RANGE = ['јануара', 'фебруара', 'марта', 'априла', 'маја', 'јуна', 'јула', 'августа', 'септембра', 'октобра', 'новембра', 'децембра']

export const serbianCyrillic: CronstrueLocale = {
    use24HourTimeFormatByDefault: () => true,
    anErrorOccuredWhenGeneratingTheExpressionD: () => 'Опис распореда није направљен. Провери синтаксу cron израза.',
    at: () => 'У',
    atSpace: () => 'У ',
    atX0: () => 'у %s',
    atReboot: () => 'Једном, при покретању',
    onTheHour: () => 'на пун сат',
    everySecond: () => 'сваке секунде',
    everyMinute: () => 'сваког минута',
    everyHour: () => 'сваког сата',
    everyX0Seconds: count => every(count, everySeconds),
    everyX0Minutes: count => every(count, everyMinutes),
    everyX0Hours: count => every(count, everyHours),
    everyMinuteBetweenX0AndX1: () => 'Сваког минута између %s и %s',
    betweenX0AndX1: () => 'између %s и %s',
    atX0SecondsPastTheMinute: () => 'у %s. секунди сваког минута',
    atX0SecondsPastTheMinuteGt20: () => null,
    secondsX0ThroughX1PastTheMinute: () => 'од %s. до %s. секунде сваког минута',
    atX0MinutesPastTheHour: () => 'у %s. минуту сваког сата',
    atX0MinutesPastTheHourGt20: () => null,
    minutesX0ThroughX1PastTheHour: () => 'од %s. до %s. минута сваког сата',
    spaceAnd: () => ' и',
    commaStartingX0: () => ', почев %s',
    commaX0ThroughX1: () => ', од %s до %s',
    commaAndX0ThroughX1: () => ' и од %s до %s',
    commaMonthX0ThroughMonthX1: () => null,
    commaYearX0ThroughYearX1: () => null,
    commaEveryDay: () => ', сваког дана',
    commaEveryX0Days: count => `, ${every(count, everyDays)}`,
    commaEveryX0DaysOfTheWeek: count => `, ${every(count, everyDays)} у недељи`,
    commaEveryX0Months: count => `, ${every(count, everyMonths)}`,
    commaEveryX0Years: count => `, ${every(count, everyYears)}`,
    commaOnlyOnX0: () => ', само у %s',
    commaAndOnX0: () => ' и у %s',
    commaOnlyInX0: () => ', само у %s',
    first: day => forDay(day, 'први', 'прву'),
    second: day => forDay(day, 'други', 'другу'),
    third: day => forDay(day, 'трећи', 'трећу'),
    fourth: day => forDay(day, 'четврти', 'четврту'),
    fifth: day => forDay(day, 'пети', 'пету'),
    commaOnThe: () => ', у',
    spaceX0OfTheMonth: () => ' %s у месецу',
    commaOnTheLastX0OfTheMonth: day => forDay(day, ', у последњи %s у месецу', ', у последњу %s у месецу'),
    dayX0: () => '%s.',
    lastDay: () => 'последњег',
    commaOnDayX0OfTheMonth: () => ', %s дана у месецу',
    commaBetweenDayX0AndX1OfTheMonth: () => ', од %s до %s дана у месецу',
    commaOnTheX0OfTheMonth: () => ', %s у месецу',
    commaOnTheLastDayOfTheMonth: () => ', последњег дана у месецу',
    commaOnTheLastWeekdayOfTheMonth: () => ', последњег радног дана у месецу',
    commaDaysBeforeTheLastDayOfTheMonth: () => ', %s дана пре краја месеца',
    firstWeekday: () => 'првог радног дана',
    weekdayNearestDayX0: () => 'радног дана најближег %s. дану',
    daysOfTheWeek: () => DAYS,
    daysOfTheWeekInCase: form => (form ? DAYS_IN_RANGE : DAYS),
    monthsOfTheYear: () => MONTHS,
    monthsOfTheYearInCase: form => (form ? MONTHS_IN_RANGE : MONTHS),
}
