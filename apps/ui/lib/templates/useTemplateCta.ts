'use client'

import { TRIAL_DAYS, formatAmount, isPaid, priceCtaLabel, trialLimitsCaption } from '@rerun/contracts'
import { track } from '@rerun/analytics/client'
import { useLocale, useTranslations } from 'next-intl'
import { useErrorText } from '@/hooks/useErrorText'
import { useTransition } from 'react'
import { toast } from 'sonner'
import { startTemplateCheckoutAction } from '@rerun/cloud/marketplace.client'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { isSubscriptionEntitled, PLAN_CURRENCY, basePriceCents, trialOffer, trialOfferLine } from '@rerun/cloud/billing'
import { startPlan } from '@rerun/cloud/billing.client'
import { CreditCard, LayoutGridIcon, ShoppingBagIcon, type LucideIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useOnboardingStore } from '@/stores/onboarding.store'
import { useSession } from '@/supabase/session/SessionProvider'
import type { LibraryTemplate } from './library'
import { useTemplateImportFlow } from './useTemplateImportFlow'

// The door this click is about to go through. `blocked` = nothing to go through, the template
// cannot be installed. `installed` = its coworkers are already on the board: the click opens them
// instead of placing others.
export type TemplateGate = 'plan' | 'purchase' | 'place' | 'installed' | 'blocked'

export type TemplateStep = { label: string; caption: string; icon: LucideIcon }

export type TemplateCta = {
    gate: TemplateGate
    label: string
    note: string | null
    // What the user will go through, in order, before their agents are on the board. Empty when a
    // single click is enough: there is nothing to announce.
    steps: TemplateStep[]
    disabled: boolean
    // Rendered as the button's title, so a disabled button still explains itself on hover.
    disabledReason: string | null
    pending: boolean
    run: () => void
    secondary?: { label: string; run: () => void }
}

// Installing a template means going through three doors in this order: having a plan, owning the
// template, placing the agents. Every surface (a shared link's card, the library panel) asks the
// same question in the same place, and every return from Stripe re-enters the ladder rather than a
// parallel path. The button label always names the next door, and `steps` announces in advance
// those that remain behind it.
export function useTemplateCta(template: LibraryTemplate, onDone: () => void): TemplateCta {
    const { workspace } = useSession()
    const manager = useWorkspaceManager()
    const isAdmin = useIsAdmin()
    const { run: startImport } = useTemplateImportFlow({ onDone })
    const [pending, startTransition] = useTransition()
    const installed = useBoardStore(s => s.agents.find(agent => agent.templateId === template.id) ?? null)
    const t = useTranslations('templates.cta')
    const tPrice = useTranslations('templates.price')
    const tManaged = useTranslations('managed')
    const tTrial = useTranslations('billing.trialOffer')
    const errorText = useErrorText()
    const locale = useLocale()

    const count = template.archiveAgentNames.length
    const paid = isPaid(template.pricing)
    const recurring = template.pricing.model === 'recurring'
    const price = formatAmount(template.pricing.amountCents, template.pricing.currency, locale)
    const planPrice = formatAmount(basePriceCents(), PLAN_CURRENCY, locale)
    const hireLabel = priceCtaLabel(template.pricing, count, tPrice, locale)

    const placeLabel = t('place', { count })

    // One free trial per workspace, with or without a card depending on the test arm. Here for the
    // label only: the server decides at the click.
    const offer = trialOffer(workspace)
    const trialEligible = offer !== 'paid'
    const trialTerms = trialOfferLine(offer, tTrial, locale)

    const trialStep: TemplateStep = trialEligible
        ? { label: tTrial('startTrial', { days: TRIAL_DAYS }), caption: trialLimitsCaption(tTrial), icon: CreditCard }
        : { label: tTrial('subscribe', { price: planPrice }), caption: tTrial('billedToday'), icon: CreditCard }
    const payStep: TemplateStep = {
        label: recurring ? t('subscribe', { price }) : t('pay', { price }),
        caption: t('payCaption'),
        icon: ShoppingBagIcon,
    }
    const placeStep: TemplateStep = { label: placeLabel, caption: t('placeCaption', { count }), icon: LayoutGridIcon }

    const status = workspace?.subscription_status
    const entitled = isSubscriptionEntitled(status)

    // Door 1. Card-less trial, card Checkout or immediate billing: the server decides (startPlan).
    // The template is parked BEFORE: it is the only trace that survives the round trip, and it is
    // what PostPaymentDialog re-reads on return to resume the ladder where it stopped.
    const startTrial = () => {
        useOnboardingStore.getState().setPendingTemplate({ slug: template.slug, title: template.title, agentCount: count, needsPlacement: true })
        startTransition(() => startPlan('template_cta'))
    }

    // Door 2.
    const buy = () => {
        track('template_purchase_started', { slug: template.slug, price_kind: template.pricing.model, amount_cents: template.pricing.amountCents })
        startTransition(async () => {
            const result = await startTemplateCheckoutAction(template.slug)
            if (!result.ok) {
                // The missing plan should no longer happen here (door 1 comes first), but the
                // server stays the authority: if it says so, start again from the trial.
                if ('needsPlan' in result) startTrial()
                else toast.error(errorText(result))
                return
            }
            // Free and already-owned come back from the server rather than being assumed here: the
            // template may have been bought from another tab.
            if (result.outcome.kind === 'checkout') window.location.href = result.outcome.url
            else startImport(template)
        })
    }

    // Door 3.
    const use = () => startImport(template)

    if (count === 0) {
        return { gate: 'blocked', label: t('useTemplate'), note: t('nothingCaptured'), steps: [], disabled: true, disabledReason: null, pending: false, run: () => {} }
    }

    // Coworkers already placed open first: a second team with the same names, each to install from
    // scratch, is only placed on an explicit "Install again". A lapsed subscription goes through
    // anyway, it is what turns the coworkers already there back on.
    if (installed && (template.access !== 'lapsed' || isAdmin)) {
        return {
            gate: 'installed',
            label: t('open', { name: installed.name }),
            note: t('alreadyOnBoard'),
            steps: [],
            disabled: false,
            disabledReason: null,
            pending: false,
            run: () => {
                useBoardStore.getState().openAgentChat(installed.id)
                onDone()
            },
            secondary: { label: t('installAgain'), run: () => startImport(template, { again: true }) },
        }
    }

    // The sandbox has no plan and no card of its own, so it can hold a draft but never a purchase.
    if (paid && workspace?.is_sandbox && !template.isMine && !isAdmin) {
        return { gate: 'blocked', label: hireLabel, note: null, steps: [], disabled: true, disabledReason: t('sandboxCannotBuy'), pending: false, run: () => {} }
    }

    const ownedOrGranted = template.owned || isAdmin

    // What an organization runs is neither sold a template nor a plan.
    if (manager && (!entitled || !ownedOrGranted)) {
        const reason = entitled ? tManaged('templateUnavailable') : tManaged('paused.reason', { manager: manager.name })
        return { gate: 'blocked', label: t('useTemplate'), note: null, steps: [], disabled: true, disabledReason: reason, pending: false, run: () => {} }
    }

    if (!entitled) {
        return {
            gate: 'plan',
            label: trialEligible
                ? ownedOrGranted
                    ? t('trialInstall')
                    : recurring
                      ? t('trialThenSubscribe', { price })
                      : t('trialThenPay', { price })
                : ownedOrGranted
                  ? t('planInstall', { plan: planPrice })
                  : recurring
                    ? t('planThenSubscribe', { plan: planPrice, price })
                    : t('planThenPay', { plan: planPrice, price }),
            note: trialEligible
                ? ownedOrGranted
                    ? trialTerms
                    : t('trialBilledSeparately', { terms: trialTerms })
                : ownedOrGranted
                  ? tTrial('trialUsed')
                  : t('trialUsedBilledSeparately'),
            steps: ownedOrGranted ? [trialStep, placeStep] : [trialStep, payStep, placeStep],
            disabled: false,
            disabledReason: null,
            pending,
            run: startTrial,
        }
    }

    if (template.access === 'lapsed' && !isAdmin) {
        return {
            gate: 'purchase',
            label: t('resubscribe', { price }),
            note: t('lapsed'),
            steps: [payStep, placeStep],
            disabled: false,
            disabledReason: null,
            pending,
            run: buy,
        }
    }

    if (!ownedOrGranted) {
        return {
            gate: 'purchase',
            label: hireLabel,
            note: workspace?.name ? t('billedTo', { workspace: workspace.name }) : null,
            steps: [payStep, placeStep],
            disabled: false,
            disabledReason: null,
            pending,
            run: buy,
        }
    }

    return {
        gate: 'place',
        label: placeLabel,
        note: template.isMine ? t('yours') : paid && template.access === 'active' ? tPrice('purchased') : null,
        steps: [],
        disabled: false,
        disabledReason: null,
        pending,
        run: use,
    }
}
