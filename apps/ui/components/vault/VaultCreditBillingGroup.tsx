'use client'

import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { CoinsIcon } from '@/lib/icons'
import type { VaultUsagePrice } from '@/lib/vault/types'
import { useBillingStore } from '@/stores/billing.store'
import { UsagePriceLabel } from './UsagePriceLabel'

// An app Rerun pays per call (X) says first what one call costs and that it comes off the Rerun credit,
// the sentence on a line that wraps rather than cut on a phone.
// A used-up credit refuses every call: the row says so and offers the credit.
export function VaultCreditBillingGroup({ price }: { price: VaultUsagePrice }) {
    const t = useTranslations('vault.creditBilling')
    const credit = useRerunCredit()
    const openBilling = useBillingStore(s => s.openBilling)
    const usedUp = !!credit.paused || !!credit.none || credit.usedMicros >= credit.budgetMicros
    if (credit.closed) return null

    return (
        <Appear preset="rise">
            <PanelSection label={t('title')}>
                <PanelList>
                    <PanelRow
                        icon={CoinsIcon}
                        title={usedUp ? <span className="text-warning">{t('usedUp')}</span> : <UsagePriceLabel price={price} />}
                        description={t('paidWith')}
                        actions={
                            <Button size="xs" variant={usedUp ? 'default' : 'outline'} onClick={() => openBilling(usedUp ? 'credit_pack' : undefined, 'vault_credit_sold_app')} data-testid="vault-credit-billing-action">
                                {usedUp ? t('buy') : t('billing')}
                            </Button>
                        }
                    />
                </PanelList>
            </PanelSection>
        </Appear>
    )
}
