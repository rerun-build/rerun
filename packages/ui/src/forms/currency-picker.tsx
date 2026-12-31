'use client'

import { CURRENCIES, CURRENCY_COOKIE, CURRENCY_COOKIE_MAX_AGE, DEFAULT_CURRENCY, preferredCurrency, readCookie, writeSharedCookie, type Currency } from '@rerun/contracts'
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react'

import { useKitTranslations } from '../locale'
import { Segmented } from '../primitives/segmented'

const LABELS: Record<Currency, string> = { usd: '$ USD', eur: '€ EUR' }

export const currencyLabel = (currency: Currency) => LABELS[currency]

// `setCurrency` is null where the currency is settled: prices are written in it and no choice shows.
type CurrencyChoice = { currency: Currency; setCurrency: ((currency: Currency) => void) | null }

const CurrencyContext = createContext<CurrencyChoice>({ currency: DEFAULT_CURRENCY, setCurrency: null })

/** What every price under it is written in. */
export function CurrencyProvider({ currency, onChange = null, children }: { currency: Currency; onChange?: ((currency: Currency) => void) | null; children: ReactNode }) {
    const choice = useMemo(() => ({ currency, setCurrency: onChange }), [currency, onChange])
    return <CurrencyContext.Provider value={choice}>{children}</CurrencyContext.Provider>
}

export const useCurrency = () => useContext(CurrencyContext)

// Kept beside the cookie: a browser that refuses cookies still follows the choice on the page.
let picked: Currency | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

const readPreferred = () => preferredCurrency(picked ?? readCookie(CURRENCY_COOKIE), Intl.DateTimeFormat().resolvedOptions().timeZone)

function pickCurrency(currency: Currency) {
    picked = currency
    writeSharedCookie(CURRENCY_COOKIE, currency, CURRENCY_COOKIE_MAX_AGE)
    for (const listener of listeners) listener()
}

/** The person's own currency: the one they picked on the site or in the app, else the one of their country. In dollars until the browser has answered. */
export function usePreferredCurrency(): { currency: Currency; pickCurrency: (currency: Currency) => void } {
    return { currency: useSyncExternalStore(subscribe, readPreferred, () => DEFAULT_CURRENCY), pickCurrency }
}

/** Lets the person choose what they are about to pay in, for everything under it. `fixed`: prices only shown, where a choice would be out of place. */
export function PreferredCurrency({ fixed = false, children }: { fixed?: boolean; children: ReactNode }) {
    const { currency, pickCurrency: onChange } = usePreferredCurrency()
    return (
        <CurrencyProvider currency={currency} onChange={fixed ? null : onChange}>
            {children}
        </CurrencyProvider>
    )
}

export function CurrencyPicker({ value, onChange, disabled, className }: { value: Currency; onChange: (currency: Currency) => void; disabled?: boolean; className?: string }) {
    const t = useKitTranslations()
    return <Segmented value={value} onChange={onChange} disabled={disabled} className={className} variant="compact" label={t('forms.currency')} options={CURRENCIES.map(currency => ({ value: currency, label: currencyLabel(currency) }))} />
}
