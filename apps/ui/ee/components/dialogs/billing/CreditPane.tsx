'use client'

import { useTranslations } from 'next-intl'

import { ShowcasePacks } from './credit-packs/ShowcasePacks'
import { useCreditPackPurchase } from './credit-packs/useCreditPackPurchase'
import { CardOnFile, RightTitle } from './parts'

export type CreditPurchased = { title: string; body: string }

// Rerun credit bought once: the packs never expire. With no card on file a pack opens a Stripe
// Checkout page, and the credit lands when the payment does.
export function CreditPane({ onBack, onDone }: { onBack?: () => void; onDone: (success: CreditPurchased) => void }) {
    const t = useTranslations('billing')
    const purchase = useCreditPackPurchase({ onPaid: ({ added }) => onDone({ title: t('plan.credit.addedTitle'), body: t('plan.credit.addedBody', { count: added }) }) })

    return (
        <>
            <RightTitle onBack={onBack}>{t('plan.credit.title')}</RightTitle>
            <div className="mt-6 flex flex-col gap-4">
                <ShowcasePacks
                    onPay={purchase.pay}
                    prices={purchase.prices}
                    paying={purchase.paying}
                    disabled={!purchase.settled}
                    disabledReason={purchase.disabledReason}
                    error={purchase.error}
                    consent={purchase.consent}
                />
                {purchase.card && <CardOnFile card={purchase.card} />}
            </div>
        </>
    )
}
