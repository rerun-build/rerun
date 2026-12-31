'use client'

import { cloneElement, type ReactElement } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { appInfo } from '@/lib/apps/catalog'
import type { AppsOverview } from '@/lib/apps/types'
import { pricePerInterval, shortDate, slotPriceLabel } from './paid-app-copy'

// What is agreed to before a slot is billed: a new one, or one that was given back.

// A lifetime workspace's first slot needs no confirmation here: Stripe's Checkout page is one.
export function AddSlotConfirm({ overview, pending, onAddSlot, children }: { overview: AppsOverview; pending: boolean; onAddSlot: () => void; children: ReactElement<{ onClick?: () => void }> }) {
    const t = useTranslations('apps')
    if (overview.slotsCheckout) return cloneElement(children, { onClick: onAddSlot })
    return (
        <ConfirmDialog
            title={t('addSlot.title', { provider: appInfo(overview.slug).providerLabel })}
            description={t(overview.lifetime ? 'addSlot.descriptionLifetime' : 'addSlot.description', { price: slotPriceLabel(t, overview) })}
            confirmLabel={t('addSlot.confirm')}
            confirmVariant="default"
            pending={pending}
            onConfirm={onAddSlot}
        >
            {children}
        </ConfirmDialog>
    )
}

// Slots set to end run on once an account fills one: that is a charge to agree to, never a surprise (RER-2054).
export function ConnectConfirm({ overview, onConnectStart, children }: { overview: AppsOverview; onConnectStart: () => void; children: ReactElement<{ onClick?: () => void }> }) {
    const t = useTranslations('apps')
    const locale = useLocale()
    const { resumes, slotsEndAt } = overview
    if (!resumes || !slotsEndAt) return cloneElement(children, { onClick: onConnectStart })
    return (
        <ConfirmDialog
            title={t('resumeSlot.title', { count: resumes.slots })}
            description={t('resumeSlot.description', { count: resumes.slots, date: shortDate(slotsEndAt, locale), price: pricePerInterval(t, resumes.priceCents, overview.interval) })}
            confirmLabel={t('resumeSlot.confirm')}
            confirmVariant="default"
            onConfirm={onConnectStart}
        >
            {children}
        </ConfirmDialog>
    )
}
