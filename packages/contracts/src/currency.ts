import { EU_TIME_ZONES } from './eu-time-zones.js'

export const CURRENCIES = ['usd', 'eur'] as const
export type Currency = (typeof CURRENCIES)[number]

// Named wherever something is sold: left out, Stripe picks the currency from the buyer's IP address.
export const DEFAULT_CURRENCY: Currency = 'usd'

export function isCurrency(value: unknown): value is Currency {
    return CURRENCIES.includes(value as Currency)
}

// A currency read from the database or from Stripe, which know more of them than Rerun sells in.
export function currencyOf(value: string | null | undefined): Currency {
    return isCurrency(value) ? value : DEFAULT_CURRENCY
}

export function otherCurrency(currency: Currency): Currency {
    return currency === 'usd' ? 'eur' : 'usd'
}

// The currency a person picked, on the site or in the app. Only a choice is written there, never a guess.
export const CURRENCY_COOKIE = 'rerun-currency'
export const CURRENCY_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

const EU_ZONES_OUTSIDE_THE_EURO = new Set(['Europe/Bucharest', 'Europe/Budapest', 'Europe/Copenhagen', 'Europe/Prague', 'Europe/Stockholm', 'Europe/Warsaw'])
const EURO_ZONES_OUTSIDE_THE_EU = ['Europe/Andorra', 'Europe/Monaco', 'Europe/San_Marino', 'Europe/Vatican']

const EURO_TIME_ZONES: ReadonlySet<string> = new Set([...EU_TIME_ZONES.filter(zone => !EU_ZONES_OUTSIDE_THE_EURO.has(zone)), ...EURO_ZONES_OUTSIDE_THE_EU])

// What is offered to someone who picked nothing: euros where people pay in euros.
export function suggestedCurrency(timeZone: string | null | undefined): Currency {
    return timeZone && EURO_TIME_ZONES.has(timeZone) ? 'eur' : DEFAULT_CURRENCY
}

export function preferredCurrency(chosen: string | null | undefined, timeZone: string | null | undefined): Currency {
    return isCurrency(chosen) ? chosen : suggestedCurrency(timeZone)
}
