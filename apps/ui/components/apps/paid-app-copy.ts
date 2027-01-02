import { TRIAL_DAYS, appNeedsSlot, formatAmount } from '@rerun/contracts'
import { formatDate } from '@rerun/i18n/format'
import type { useTranslations } from 'next-intl'
import { isStoreBilled } from '@rerun/cloud/billing'
import { isCoworkerAppSlug, type AppsOverview, type AppSlug } from '@/lib/apps/types'
import { appInfo } from '@/lib/apps/catalog'

// What the paid app screens say about a workspace's slots: their price, what is offered, why nothing
// new can be connected.

export type AppsTranslator = ReturnType<typeof useTranslations<'apps'>>

export function pricePerInterval(t: AppsTranslator, cents: number, { interval, currency }: Pick<AppsOverview, 'interval' | 'currency'>): string {
    return t(interval === 'yearly' ? 'slotPrice.yearly' : 'slotPrice.monthly', { price: formatAmount(cents, currency) })
}

export function slotPriceLabel(t: AppsTranslator, overview: Pick<AppsOverview, 'slotPriceCents' | 'interval' | 'currency'>): string {
    return pricePerInterval(t, overview.slotPriceCents, overview)
}

// A workspace on its trial may never have seen what the plan costs: the slot's price names it too.
export function planPriceLabel(t: AppsTranslator, overview: Pick<AppsOverview, 'planPriceCents' | 'interval' | 'currency'>): string {
    return pricePerInterval(t, overview.planPriceCents, overview)
}

export function zeroLabel({ currency }: Pick<AppsOverview, 'currency'>): string {
    return formatAmount(0, currency)
}

export function shortDate(iso: string, locale: string) {
    return formatDate(iso, locale, { month: 'long', day: 'numeric' })
}

export function slotTotal(overview: AppsOverview): number {
    return Math.max(overview.stripeSlots + (overview.subscriberTrialEndsAt ? 1 : 0), overview.accountCount)
}

export function workspaceBlockedReason(t: AppsTranslator, overview: AppsOverview): string | undefined {
    if (!overview.subscribed) return overview.managed ? t('blocked.paused') : t('blocked.notSubscribed')
    if (overview.paused) return t('blocked.paused')
    return undefined
}

// A client workspace asks the organization that runs it for another slot.
export function managedAskMore(t: AppsTranslator, manager: string): string {
    return t('managed.askMore', { organization: manager })
}

// Whether disconnecting this account gives its trial slot back. A trial taken in a store keeps the slots bought there.
export function leavesTrialSlot(slug: AppSlug, workspace: { billing_provider: string | null; subscription_status: string | null } | null | undefined): boolean {
    return !isCoworkerAppSlug(slug) && workspace?.subscription_status === 'trialing' && !isStoreBilled(workspace)
}

export function disconnectDescriptionKey({ slug, managed, lifetime, workspaceTrialing }: Pick<AppsOverview, 'slug' | 'managed' | 'lifetime' | 'workspaceTrialing'>) {
    if (slug === 'slack') return 'accounts.disconnectDescriptionSlack'
    if (slug === 'teams') return 'accounts.disconnectDescriptionTeams'
    if (slug === 'telegram') return 'accounts.disconnectDescriptionTelegram'
    if (managed) return 'managed.disconnectDescription'
    if (lifetime) return 'accounts.disconnectDescriptionLifetime'
    return workspaceTrialing ? 'accounts.disconnectDescriptionTrial' : 'accounts.disconnectDescription'
}

// Why nothing new can be connected right now, if so.
export function blockedReason(t: AppsTranslator, overview: AppsOverview, manager: string): string | undefined {
    const workspaceBlocked = workspaceBlockedReason(t, overview)
    if (workspaceBlocked || !appNeedsSlot(overview.slug)) return workspaceBlocked
    if (overview.managed && overview.allowance === 'buy_slot') return managedAskMore(t, manager)
    if (overview.allowance === 'buy_slot' && overview.workspaceTrialing) return t(overview.lifetime ? 'blocked.lifetimeTrialSlot' : 'blocked.trialSlot', { provider: appInfo(overview.slug).providerLabel })
    return undefined
}

export function slotsDescription(t: AppsTranslator, overview: AppsOverview, locale: string, manager: string): string {
    if (overview.managed) return t('managed.slots', { organization: manager })
    if (overview.slotsEndAt) return t('slots.lifetimeEnding', { date: shortDate(overview.slotsEndAt, locale) })
    if (overview.lifetime) return overview.workspaceTrialing ? t('slots.lifetimeTrial', { price: slotPriceLabel(t, overview) }) : t('slots.lifetime', { price: slotPriceLabel(t, overview) })
    if (overview.subscriberTrialEndsAt) return t('slots.subscriberTrial', { date: shortDate(overview.subscriberTrialEndsAt, locale), price: slotPriceLabel(t, overview) })
    if (overview.workspaceTrialing && overview.stripeSlots > 0) return t('slots.workspaceTrial', { zero: zeroLabel(overview), price: slotPriceLabel(t, overview), planPrice: planPriceLabel(t, overview) })
    return t('slots.paid', { price: slotPriceLabel(t, overview) })
}

export function offer(t: AppsTranslator, overview: AppsOverview, locale: string, manager: string): { headline: string; detail: string } {
    if (overview.managed) {
        return overview.allowance === 'buy_slot'
            ? { headline: t('managed.full'), detail: managedAskMore(t, manager) }
            : { headline: t('offer.freeSlot.headline'), detail: t('managed.given', { organization: manager }) }
    }
    const price = slotPriceLabel(t, overview)
    const slotPrice = t('offer.buySlot.headline', { price })
    if (overview.slotsCheckoutTrialDays > 0) return { headline: t('offer.subscriberTrial.headline', { days: overview.slotsCheckoutTrialDays }), detail: t('offer.lifetimeTrial.detail', { price }) }
    if (overview.lifetime && overview.allowance === 'buy_slot') return { headline: slotPrice, detail: t('offer.lifetimeSlot.detail') }
    if (overview.allowance === 'subscriber_trial') return { headline: t('offer.subscriberTrial.headline', { days: TRIAL_DAYS }), detail: t('offer.subscriberTrial.detail', { price }) }
    // A lifetime workspace is on the trial of its slots subscription, not of a Pro plan it does not have.
    if (overview.allowance === 'workspace_trial_slot' && overview.lifetime) return { headline: t('offer.workspaceTrial.headline', { zero: zeroLabel(overview) }), detail: t('offer.lifetimeTrial.detail', { price }) }
    if (overview.allowance === 'workspace_trial_slot') return { headline: t('offer.workspaceTrial.headline', { zero: zeroLabel(overview) }), detail: t('offer.workspaceTrial.detail', { price, planPrice: planPriceLabel(t, overview) }) }
    if (overview.allowance === 'free_slot') return { headline: t('offer.freeSlot.headline'), detail: freeSlotDetail(t, overview, locale) }
    return { headline: slotPrice, detail: t('offer.buySlot.detail') }
}

function freeSlotDetail(t: AppsTranslator, overview: AppsOverview, locale: string): string {
    if (!overview.lifetime) return t('offer.freeSlot.detail')
    if (overview.slotsEndAt) return t('offer.freeSlot.detailLifetimeEnding', { date: shortDate(overview.slotsEndAt, locale) })
    return t('offer.freeSlot.detailLifetime')
}

export function freeSlotHint(t: AppsTranslator, overview: AppsOverview): string {
    if (overview.allowance === 'subscriber_trial') return t('accounts.freeSlotHint.subscriberTrial', { days: TRIAL_DAYS })
    if (overview.allowance === 'workspace_trial_slot') return t('accounts.freeSlotHint.workspaceTrial', { zero: zeroLabel(overview) })
    return t('accounts.freeSlotHint.default', { provider: appInfo(overview.slug).providerLabel })
}
