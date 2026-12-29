import { STORAGE_PACK_GIB, type StoreBilling, type StoreProductKind } from '@rerun/contracts'
import { router } from 'expo-router'

import { planDates } from '@/components/billing/bits'
import { openWebApp } from '@/components/billing/PaywallScreen'
import { ADDONS, SubscriptionScreen, type SubscriptionAddon, type SubscriptionView } from '@/components/billing/SubscriptionScreen'
import { storefront } from '@/store'
import { sellsHere, sellsKind } from '@/store/offers'
import { useUpgrade } from '@/store/useStoreBilling'
import { useStorePurchase } from '@/store/useStorePurchase'

// Every subscription of the store: Restore brings back any of them.
const SUBSCRIPTION_KINDS: readonly StoreProductKind[] = ['plan', 'machine', 'storage', 'linkedin_slot', 'whatsapp_slot', 'slack_slot', 'telegram_slot']

const ADDON_SHEETS: Record<SubscriptionAddon, { kind: 'machine' | 'storage' | 'slot'; app?: string }> = {
    machine: { kind: 'machine' },
    storage: { kind: 'storage' },
    linkedin: { kind: 'slot', app: 'linkedin_slot' },
    whatsapp: { kind: 'slot', app: 'whatsapp_slot' },
    slack: { kind: 'slot', app: 'slack_slot' },
    telegram: { kind: 'slot', app: 'telegram_slot' },
}

function subscriptionView(billing: StoreBilling): SubscriptionView {
    const { plan, options } = billing
    return {
        source: plan.billedBy,
        interval: plan.interval,
        ...planDates(plan),
        credits: billing.credits,
        creditTotal: billing.creditTotal ?? null,
        machine: options.machine,
        storageGb: options.storagePacks * STORAGE_PACK_GIB,
        accounts: { linkedin: options.linkedinSlots, whatsapp: options.whatsappSlots, slack: options.slackSlots, telegram: options.telegramSlots ?? 0 },
    }
}

// An account the store no longer sells keeps its line only where the workspace still holds one.
function shownAddons(billing: StoreBilling, view: SubscriptionView): SubscriptionAddon[] {
    if (!sellsHere(billing)) return [...ADDONS]
    return ADDONS.filter(addon => {
        if (addon === 'machine' || addon === 'storage') return true
        return view.accounts[addon] > 0 || sellsKind(billing, `${addon}_slot`)
    })
}

const openSheet = (params: { kind: string; app?: string }) => router.push({ pathname: '/purchase', params })

// The Subscription page of the settings, read from the hub and sold through this phone's store.
export function SubscriptionSettings() {
    const store = useStorePurchase({ surface: 'subscription', kinds: SUBSCRIPTION_KINDS })
    const onUpgrade = useUpgrade()
    const billing = store.billing
    const view = billing ? subscriptionView(billing) : null
    return (
        <SubscriptionScreen
            view={view}
            store={storefront().provider}
            webCheckout={Boolean(billing?.webCheckout)}
            onUpgrade={onUpgrade}
            onManage={store.manage}
            onRestore={store.restore}
            onWeb={openWebApp}
            onAddCredit={sellsKind(billing, 'credit') ? () => openSheet({ kind: 'credit' }) : null}
            addons={billing && view ? shownAddons(billing, view) : undefined}
            onAddon={addon => openSheet(ADDON_SHEETS[addon])}
        />
    )
}
