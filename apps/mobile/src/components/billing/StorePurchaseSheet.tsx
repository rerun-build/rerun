import type { StoreProductKind, StoreSlotKind } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

import { useWebCheckout } from '@/components/billing/PaywallScreen'
import { PurchaseSheet, type PurchaseKind } from '@/components/billing/PurchaseSheet'
import { webHost } from '@/config/environment'
import { defaultOption, purchaseOptions, webHeld } from '@/store/offers'
import { sellsKind } from '@/store/useStoreBilling'
import { useStorePurchase } from '@/store/useStorePurchase'

const SLOT_ADDONS: Record<StoreSlotKind, 'linkedin' | 'whatsapp' | 'slack' | 'telegram'> = { linkedin_slot: 'linkedin', whatsapp_slot: 'whatsapp', slack_slot: 'slack', telegram_slot: 'telegram' }

const KINDS: Record<Exclude<PurchaseKind, 'slot'> | StoreSlotKind, readonly StoreProductKind[]> = {
    credit: ['credit'],
    machine: ['machine'],
    storage: ['storage'],
    linkedin_slot: ['linkedin_slot'],
    whatsapp_slot: ['whatsapp_slot'],
    slack_slot: ['slack_slot'],
    telegram_slot: ['telegram_slot'],
}

// The purchase sheet with the store's options and what the workspace already holds. `onDone` once the
// hub has the purchase.
export function StorePurchaseSheet({ kind, app, reason, onDone, onClose }: { kind: PurchaseKind; app: StoreSlotKind; reason: boolean; onDone: () => void; onClose: () => void }) {
    const t = useTranslations('mobileBilling.subscription.addon')
    const tHeld = useTranslations('mobileBilling.sheet.held')
    const tSize = useTranslations('mobileBilling.subscription.size')
    // Closed while the hub was taking the purchase: going back would leave the screen under it.
    const open = useRef(true)
    useEffect(
        () => () => {
            open.current = false
        },
        []
    )
    const kinds = KINDS[kind === 'slot' ? app : kind]
    const store = useStorePurchase({ surface: 'sheet', kinds, onPurchased: () => open.current && onDone() })
    const [chosen, setChosen] = useState<string | null>(null)
    const openWeb = useWebCheckout('credit')
    const sheet = kind === 'slot' ? { kind, app } : { kind }
    const options = store.items ? purchaseOptions(sheet, store.items, store.billing) : null
    const web = webHeld(sheet, store.billing)
    const held = !web ? null : web.kind === 'storage' ? tHeld('storage', { gb: web.gb }) : web.kind === 'slot' ? tHeld('slot', { count: web.accounts }) : tHeld('machine', { size: tSize(web.size) })
    // The store answered with no price at all; a sheet with prices and nothing left to sell is not this.
    const unpriced = store.items !== null && Object.keys(store.items).length === 0 ? { onRetry: store.retryPrices } : null
    // The hub answered that the store does not sell this here: no price will ever come to wait for.
    const notSold = store.billing !== null && !kinds.some(product => sellsKind(store.billing, product)) ? webHost : null
    const selectedId = chosen ?? (options ? (defaultOption(options)?.id ?? null) : null)
    return (
        <PurchaseSheet
            kind={kind}
            options={options}
            selectedId={selectedId}
            app={t(SLOT_ADDONS[app])}
            reason={reason}
            status={store.status}
            onSelect={id => {
                setChosen(id)
                store.clearFailure()
            }}
            onBuy={() => selectedId && store.purchase(selectedId)}
            onWeb={kind === 'credit' && store.billing?.webCheckout ? openWeb : undefined}
            onClose={onClose}
            held={held}
            unpriced={unpriced}
            notSold={notSold}
        />
    )
}
