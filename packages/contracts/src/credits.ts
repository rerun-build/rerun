// The user never sees the Rerun credit in dollars: one dollar of it is 100 credits. The ledger stays
// in micro-dollars (`rerun_*_micros`, `billed_micros`) and the plan constants in whole dollars; only
// what is shown is converted, here.
export const CREDITS_PER_USD = 100

export const MICROS_PER_CREDIT = 10_000

// Under this share of its credit, a workspace hears that it runs low: the `credit.low` webhook, and the
// one relaunch of the Chief of Staff's plan card.
export const LOW_CREDIT_SHARE = 0.2

export type CreditTone = 'ok' | 'low' | 'critical' | 'out'

// How a balance reads against the whole credit it comes from, the same in the workspace menu and the
// mobile app: orange under a quarter left, red under a tenth, then out.
export function creditTone(left: number, whole: number): CreditTone {
    if (left <= 0) return 'out'
    const leftShare = whole > 0 ? left / whole : 1
    if (leftShare < 0.1) return 'critical'
    return leftShare < 0.25 ? 'low' : 'ok'
}

export const creditsFromUsd = (usd: number) => Math.round(usd * CREDITS_PER_USD)

export const creditsFromMicros = (micros: number) => Math.round(micros / MICROS_PER_CREDIT)

// What the hub answers to a coworker's `rerun_credit` call: the ledger in micro-dollars, converted
// to credits by the engine before the coworker reads it.
export type HubRerunCredit = { remainingMicros: number; usedMicros: number; totalMicros: number; paused: boolean; resetsAt: string | null }

// A balance or a cost as a bare figure, "1,250". A cost under one credit reads "<1" rather than "0",
// so a paid call never looks free.
// `locale` only changes the digit grouping ("1,250", "1 250", "1.250"); the word "credits" goes
// through the app's translations.
export function formatCredits(micros: number, locale = 'en'): string {
    const value = micros / MICROS_PER_CREDIT
    if (value > 0 && value < 1) return '<1'
    return Math.round(value).toLocaleString(locale === 'en' ? 'en-US' : locale)
}

// For the text a model reads, in English: what a person reads goes through a plural of the language pack.
export function formatCreditsLabel(micros: number): string {
    const figure = formatCredits(micros)
    return `${figure} ${figure === '1' || figure === '<1' ? 'credit' : 'credits'}`
}
