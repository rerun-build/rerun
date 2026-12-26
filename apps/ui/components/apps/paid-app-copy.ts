import { TRIAL_DAYS, formatAmount } from '@rerun/contracts'
import { formatDate } from '@rerun/i18n/format'
import type { useTranslations } from 'next-intl'
import { isCoworkerAppSlug, type AppSlug, type AppsOverview } from '@/lib/apps/types'
import { appInfo } from '@/lib/apps/catalog'

// What the paid app screens say about a workspace's slots: their price, what is offered, why nothing
// new can be connected.

export type AppsTranslator = ReturnType<typeof useTranslations<'apps'>>

function pricePerInterval(t: AppsTranslator, cents: number, interval: AppsOverview['interval']): string {
    return t(interval === 'yearly' ? 'slotPrice.yearly' : 'slotPrice.monthly', { price: formatAmount(cents, 'usd') })
}

export function slotPriceLabel(t: AppsTranslator, overview: Pick<AppsOverview, 'slotPriceCents' | 'interval'>): string {
    return pricePerInterval(t, overview.slotPriceCents, overview.interval)
}

// A workspace on its trial may never have seen what the plan costs: the slot's price names it too.
export function planPriceLabel(t: AppsTranslator, overview: Pick<AppsOverview, 'planPriceCents' | 'interval'>): string {
    return pricePerInterval(t, overview.planPriceCents, overview.interval)
}

function shortDate(iso: string, locale: string) {
    return formatDate(iso, locale, { month: 'long', day: 'numeric' })
}

export function slotTotal(overview: AppsOverview): number {
    return Math.max(overview.stripeSlots + (overview.subscriberTrialEndsAt ? 1 : 0), overview.connections.length)
}

export function workspaceBlockedReason(t: AppsTranslator, overview: AppsOverview): string | undefined {
    if (!overview.subscribed) return overview.managed ? t('blocked.paused') : t('blocked.notSubscribed')
    if (overview.paused) return t('blocked.paused')
    return undefined
}

// A client workspace asks the organization that runs it for another slot, a Slack or Telegram one for a coworker.
export function managedAskMore(t: AppsTranslator, overview: Pick<AppsOverview, 'slug'>, manager: string): string {
    return t(byApp(overview.slug, { slack: 'managed.askMoreCoworker', telegram: 'managed.askMoreTelegram', other: 'managed.askMore' }), { organization: manager })
}

export function managedDisconnectKey(slug: AppSlug) {
    return byApp(slug, { slack: 'managed.disconnectDescriptionCoworker', telegram: 'managed.disconnectDescriptionTelegram', other: 'managed.disconnectDescription' })
}

// Slack Pro and Telegram Pro slots each hold a coworker, and each app says so in its own words.
function byApp<K extends string>(slug: AppSlug, keys: { slack: K; telegram: K; other: K }): K {
    return slug === 'slack' || slug === 'telegram' ? keys[slug] : keys.other
}

// Why nothing new can be connected right now, if so.
export function blockedReason(t: AppsTranslator, overview: AppsOverview, manager: string): string | undefined {
    const workspaceBlocked = workspaceBlockedReason(t, overview)
    if (workspaceBlocked) return workspaceBlocked
    if (overview.managed && overview.allowance === 'buy_slot') return managedAskMore(t, overview, manager)
    if (overview.allowance === 'buy_slot' && overview.workspaceTrialing) return t(overview.lifetime ? 'blocked.lifetimeTrialSlot' : 'blocked.trialSlot', { provider: appInfo(overview.slug).providerLabel })
    return undefined
}

export function slotsDescription(t: AppsTranslator, overview: AppsOverview, locale: string, manager: string): string {
    if (overview.managed) return t('managed.slots', { organization: manager })
    if (overview.slotsEndAt) return t('slots.lifetimeEnding', { date: shortDate(overview.slotsEndAt, locale) })
    if (overview.lifetime) return overview.workspaceTrialing ? t('slots.lifetimeTrial', { price: slotPriceLabel(t, overview) }) : t('slots.lifetime', { price: slotPriceLabel(t, overview) })
    if (overview.subscriberTrialEndsAt) return t('slots.subscriberTrial', { date: shortDate(overview.subscriberTrialEndsAt, locale), price: slotPriceLabel(t, overview) })
    if (overview.workspaceTrialing && overview.stripeSlots > 0) return t('slots.workspaceTrial', { price: slotPriceLabel(t, overview), planPrice: planPriceLabel(t, overview) })
    return t('slots.paid', { price: slotPriceLabel(t, overview) })
}

export function offer(t: AppsTranslator, overview: AppsOverview, locale: string, manager: string): { headline: string; detail: string } {
    if (overview.managed) {
        return overview.allowance === 'buy_slot'
            ? { headline: t(byApp(overview.slug, { slack: 'managed.fullCoworkers', telegram: 'managed.fullTelegram', other: 'managed.full' })), detail: managedAskMore(t, overview, manager) }
            : { headline: t('offer.freeSlot.headline'), detail: t('managed.given', { organization: manager }) }
    }
    const price = slotPriceLabel(t, overview)
    // A Slack Pro or Telegram Pro slot holds a coworker, not an account of someone's.
    const perCoworker = isCoworkerAppSlug(overview.slug)
    const thenPrice = (plan: 'subscriberTrial' | 'lifetimeTrial') => (perCoworker ? t(`offer.perCoworker.${plan}`, { price }) : t(`offer.${plan}.detail`, { price }))
    const slotPrice = perCoworker ? t('offer.perCoworker.buySlot', { price }) : t('offer.buySlot.headline', { price })
    if (overview.slotsCheckoutTrialDays > 0) return { headline: t('offer.subscriberTrial.headline', { days: overview.slotsCheckoutTrialDays }), detail: thenPrice('lifetimeTrial') }
    if (overview.lifetime && overview.allowance === 'buy_slot') return { headline: slotPrice, detail: t('offer.lifetimeSlot.detail') }
    if (overview.allowance === 'subscriber_trial') return { headline: t('offer.subscriberTrial.headline', { days: TRIAL_DAYS }), detail: thenPrice('subscriberTrial') }
    // A lifetime workspace is on the trial of its slots subscription, not of a Pro plan it does not have.
    if (overview.allowance === 'workspace_trial_slot' && overview.lifetime) return { headline: t('offer.workspaceTrial.headline'), detail: thenPrice('lifetimeTrial') }
    if (overview.allowance === 'workspace_trial_slot') return { headline: t('offer.workspaceTrial.headline'), detail: t(perCoworker ? 'offer.perCoworker.workspaceTrial' : 'offer.workspaceTrial.detail', { price, planPrice: planPriceLabel(t, overview) }) }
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
    if (overview.allowance === 'workspace_trial_slot') return t('accounts.freeSlotHint.workspaceTrial')
    if (overview.slug === 'slack' || overview.slug === 'telegram') return t(`accounts.freeSlotHint.${overview.slug}`)
    return t('accounts.freeSlotHint.default', { provider: appInfo(overview.slug).providerLabel })
}
