'use client'

import { OPENCODE_PLAN } from '@/components/dialogs/subscription-offer/OfferConnect'
import { Button } from '@/components/ui/button'
import { GlassStatus } from '@/components/ui/glass-status'
import { Progress } from '@/components/ui/progress'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { KeyIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { formatCredits } from '@rerun/contracts'
import { PANEL_CARD, PanelRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

// What the Chief of Staff can offer: the plans billed flat (Claude, ChatGPT, SuperGrok, Google AI, Kimi Code, Microsoft 365
// Copilot), plus OpenCode
// where the machine runs it. The workspace decides which are offered (a restricted lifetime has no
// Claude), never the model.
const OFFERED_PLANS = ['claude', 'codex', 'grok', 'antigravity', 'kimi', 'microsoft', 'opencode'] as const

export type OfferedPlan = (typeof OFFERED_PLANS)[number]

export function isOfferedPlan(provider: string): provider is OfferedPlan {
    return (OFFERED_PLANS as readonly string[]).includes(provider)
}

// OpenCode Go is a product name, the same in every language.
export function useOfferedPlanName(): (plan: OfferedPlan) => string {
    const tPlans = useTranslations('dialogs.subscriptionOffer.plans')
    return plan => (plan === 'opencode' ? OPENCODE_PLAN : tPlans(plan))
}

// Each plan wears its provider's own colour, the same in both themes: a brand, not a state.
const PLAN_TILE: Record<OfferedPlan, { row: string; button: string }> = {
    claude: { row: 'bg-linear-to-br from-[#E08A6C] to-[#C8623F]', button: 'text-[#B5532F]' },
    codex: { row: 'bg-linear-to-br from-[#19B38D] to-[#0B8566]', button: 'text-[#0B7A5E]' },
    grok: { row: 'bg-linear-to-br from-[#3A3A3C] to-[#0B0B0C]', button: 'text-[#0B0B0C]' },
    antigravity: { row: 'bg-linear-to-br from-[#4285F4] to-[#1A5DC8]', button: 'text-[#1A5DC8]' },
    kimi: { row: 'bg-linear-to-br from-[#1E2A44] to-[#0A0F1C]', button: 'text-[#0A0F1C]' },
    microsoft: { row: 'bg-linear-to-br from-[#2B88D8] to-[#0F5CA8]', button: 'text-[#0F5CA8]' },
    opencode: { row: 'bg-linear-to-br from-[#4A4543] to-[#1F1C1B]', button: 'text-[#1F1C1B]' },
}

export type SubscriptionOfferState = { kind: 'open' } | { kind: 'connected'; name: string } | { kind: 'declined' }

// In micro-dollars, as the ledger keeps it; shown in credits. Null where nothing is sold: the meter goes.
export type CreditBalance = { leftMicros: number; totalMicros: number }

type SubscriptionOfferCardProps = {
    plans: OfferedPlan[]
    state: SubscriptionOfferState
    credit?: CreditBalance | null
    onConnect: (plan: OfferedPlan) => void
    onApiKey: () => void
    onDecline: () => void
    // Once declined, the folded line still leads to the AI providers panel, on its list.
    onOpenProviders: () => void
    className?: string
}

// Left under the Chief of Staff's message when it offers to run the team on a plan the person already
// pays for: the credit as it stands first, so the benefit is read before the choice, then one row per
// plan that lands on the add page of that provider in AI providers. "Not now" folds it into a line,
// and the conversation goes on either way.
export function SubscriptionOfferCard({ plans, state, credit, onConnect, onApiKey, onDecline, onOpenProviders, className }: SubscriptionOfferCardProps) {
    const t = useTranslations('foreman.subscriptionCard')
    const planName = useOfferedPlanName()
    const locale = useLocale()
    const credits = useWorkspaceFeature('credits')

    if (state.kind === 'connected') return <ConnectedLine name={state.name} className={className} />
    if (state.kind === 'declined') return <DeclinedLine onReopen={onOpenProviders} className={className} />

    return (
        <div className={cn('flex flex-col gap-3 p-3', PANEL_CARD, className)}>
            {credit ? (
                <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium tabular-nums">{t('creditLeft', { left: formatCredits(credit.leftMicros, locale), total: formatCredits(credit.totalMicros, locale) })}</span>
                    <Progress value={credit.totalMicros > 0 ? (credit.leftMicros / credit.totalMicros) * 100 : 0} className="h-1.5" />
                    <span className="text-xs text-muted-foreground">{t('ownPlan')}</span>
                </div>
            ) : (
                <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">{t('title')}</span>
                    {credits && <span className="text-xs text-muted-foreground">{t('ownPlan')}</span>}
                </div>
            )}
            <div className="flex flex-col gap-1.5">
                {plans.map(plan => (
                    <PanelRow
                        key={plan}
                        className={cn('border-black/10 p-2 text-white shadow-(--relief-solid) transition-shadow hover:shadow-(--relief-solid-hover)', PLAN_TILE[plan].row)}
                        leading={<ProviderIcon provider={plan} className="size-4 shrink-0 fill-white text-white" />}
                        title={planName(plan)}
                        onClick={() => onConnect(plan)}
                        actions={
                            <Button size="xs" className={cn('bg-white shadow-sm hover:bg-white/90', PLAN_TILE[plan].button)}>
                                {t('connect')}
                            </Button>
                        }
                    />
                ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={onApiKey}>
                    <KeyIcon />
                    {t('apiKey')}
                </Button>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onDecline}>
                    {t('notNow')}
                </Button>
            </div>
        </div>
    )
}

function ConnectedLine({ name, className }: { name: string; className?: string }) {
    const t = useTranslations('foreman.subscriptionCard')
    return (
        <div className={cn('flex items-center gap-2.5 p-3', PANEL_CARD, className)}>
            <GlassStatus size="md" />
            <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{t('connected', { name })}</span>
                <span className="text-xs text-muted-foreground">{t('connectedDetail')}</span>
            </div>
        </div>
    )
}

function DeclinedLine({ onReopen, className }: { onReopen: () => void; className?: string }) {
    const t = useTranslations('foreman.subscriptionCard')
    const credits = useWorkspaceFeature('credits')
    return (
        <div className={cn('flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground', className)}>
            <span>{t(credits ? 'declined' : 'notNow')}</span>
            <Button variant="link" size="xs" className="h-auto p-0" onClick={onReopen}>
                {t('connectLater')}
            </Button>
        </div>
    )
}
