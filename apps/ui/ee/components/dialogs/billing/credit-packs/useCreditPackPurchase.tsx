'use client'

import { useCurrency } from '@rerun/ui/forms'
import { CREDIT_PACK_OFFERS_USD, creditPriceCents, creditsFromUsd, type Currency } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ReactNode } from 'react'

import { quoteCreditPacksAction } from '@/ee/actions/billing.actions'
import { runCreditPurchase } from '@/ee/lib/billing/plan-payment'
import type { CreditQuote } from '@/ee/services/credit-purchase.service'
import { useErrorText } from '@/hooks/useErrorText'

import { TermsConsent } from '../parts'
import { packsOfUsd, type CreditPackUsd } from './shared'

type SavedCard = CreditQuote['card']

type CreditPackPaid = { amount: CreditPackUsd; added: number; chargedCents: number; card: SavedCard }

type Quotes = { prices: Record<CreditPackUsd, number>; card: SavedCard; onCheckout: boolean }

const listPrices = (currency: Currency) => Object.fromEntries(CREDIT_PACK_OFFERS_USD.map(amount => [amount, creditPriceCents(amount, currency)])) as Record<CreditPackUsd, number>

// What Stripe would charge today for each pack, asked once per currency. A failed quote reads as none: the packs
// show their list price, and the consent stays, since the server may still charge the card on file.
function useCreditPackQuotes(currency: Currency): { quotes: Quotes | null; settled: boolean } {
    const [answer, setAnswer] = useState<{ currency: Currency; quotes: Quotes | null } | null>(null)

    useEffect(() => {
        let cancelled = false
        void quoteCreditPacksAction(CREDIT_PACK_OFFERS_USD.map(packsOfUsd), currency).then(result => {
            if (cancelled) return
            if (!result.ok) return setAnswer({ currency, quotes: null })
            const card = result.quotes[0]?.card ?? null
            const prices = Object.fromEntries(CREDIT_PACK_OFFERS_USD.map((amount, index) => [amount, result.quotes[index]?.dueTodayCents ?? creditPriceCents(amount, currency)])) as Record<CreditPackUsd, number>
            // The server's word, never the card shown: it also charges at once what this screen cannot name.
            setAnswer({ currency, quotes: { prices, card, onCheckout: result.quotes[0]?.taxIncluded === false } })
        })
        return () => {
            cancelled = true
        }
    }, [currency])

    const current = answer?.currency === currency ? answer : null
    return { quotes: current?.quotes ?? null, settled: !!current }
}

// Buying one pack in one click: on a Stripe Checkout page when there is no card to charge, else on the
// card on file once the terms are accepted.
export function useCreditPackPurchase({ lockedReason, onPaid }: { lockedReason?: string; onPaid: (paid: CreditPackPaid) => void }): {
    prices: Record<CreditPackUsd, number>
    card: SavedCard
    onCheckout: boolean
    settled: boolean
    paying: CreditPackUsd | null
    error: string | null
    disabledReason: string | undefined
    consent: ReactNode
    pay: (amount: CreditPackUsd) => void
} {
    const t = useTranslations('billing.tiles.credits')
    const errorText = useErrorText()
    const { currency } = useCurrency()
    const { quotes, settled } = useCreditPackQuotes(currency)
    const [accepted, setAccepted] = useState(false)
    const [paying, setPaying] = useState<CreditPackUsd | null>(null)
    const [error, setError] = useState<string | null>(null)
    const onCheckout = quotes?.onCheckout ?? false
    const prices = quotes?.prices ?? listPrices(currency)
    const card = quotes?.card ?? null
    const asksConsent = settled && !onCheckout && !lockedReason

    const pay = async (amount: CreditPackUsd) => {
        setPaying(amount)
        setError(null)
        const result = await runCreditPurchase(packsOfUsd(amount), currency)
        if (!result.ok) {
            setPaying(null)
            return setError(errorText(result))
        }
        // Paid: the buttons stay held until the success screen takes the panel's place, so the card is
        // not charged a second time while the balance reloads.
        if (result.kind === 'checkout') return window.location.assign(result.url)
        onPaid({ amount, added: creditsFromUsd(amount), chargedCents: prices[amount], card })
    }

    return {
        prices,
        card,
        onCheckout,
        settled,
        paying,
        error,
        disabledReason: lockedReason ?? (asksConsent && !accepted ? t('acceptTerms') : undefined),
        consent: asksConsent ? <TermsConsent checked={accepted} onChange={setAccepted} /> : null,
        pay: amount => void pay(amount),
    }
}
