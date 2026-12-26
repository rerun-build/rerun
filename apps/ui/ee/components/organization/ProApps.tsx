'use client'

import { ADDON_MAX_QUANTITIES, formatAmount, PLAN_CURRENCY } from '@rerun/contracts'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { AppIcon } from '@/components/apps/PaidAppViews'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import type { ProAppSlots, WorkspaceProAppLine } from '@/ee/services/organization-pro-apps.service'
import { appInfo } from '@/lib/apps/catalog'
import { APP_ADDON_KEYS, isCoworkerAppSlug, type OrganizationAppSlug } from '@/lib/apps/types'

import { CountStepper } from './CountStepper'
import { Section } from './parts'
import type { ConsoleResult } from './types'

// WhatsApp Pro, LinkedIn Pro and Slack Pro for the clients of an agency: each account a client
// connects, or each coworker it adds to its Slack, holds a slot, and every slot is billed to the agency
// with its white label subscription.

function maxSlotsOf(slug: OrganizationAppSlug): number {
    return ADDON_MAX_QUANTITIES[APP_ADDON_KEYS[slug]]
}

function useMoney() {
    const locale = useLocale()
    return (cents: number) => formatAmount(cents, PLAN_CURRENCY, locale)
}

function SaveActions({ dirty, saving, onDiscard, onSave, blockReason }: { dirty: boolean; saving: boolean; onDiscard: () => void; onSave: () => void; blockReason?: string }) {
    const t = useTranslations('organization.proApps')
    if (!dirty) return null
    return (
        <>
            <Button variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
                {t('discard')}
            </Button>
            <TooltipDisabledReason reason={blockReason}>
                <Button size="sm" loading={saving} disabled={!!blockReason} onClick={onSave}>
                    {t('save')}
                </Button>
            </TooltipDisabledReason>
        </>
    )
}

function useDraft<Value>(saved: Value, onSave: (draft: Value) => Promise<ConsoleResult>) {
    const errorText = useErrorText()
    const [draft, setDraft] = useState<Value | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const current = draft ?? saved
    const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved)
    async function save() {
        if (draft === null) return
        setSaving(true)
        setError(null)
        const result = await onSave(draft)
        setSaving(false)
        if (!result.ok) return setError(errorText(result))
        setDraft(null)
    }
    return { current, dirty, saving, error, set: setDraft, discard: () => setDraft(null), save }
}

type ProAppsTranslator = ReturnType<typeof useTranslations<'organization.proApps'>>

// A Slack Pro or Telegram Pro slot holds a coworker, not an account of someone's.
function appCopy(t: ProAppsTranslator, app: WorkspaceProAppLine, slots: number, price: string) {
    const name = appInfo(app.slug).name
    if (isCoworkerAppSlug(app.slug)) {
        return {
            used: app.accounts > 0 ? t('workspace.coworkers', { coworkers: app.accounts, slots }) : t('workspace.noCoworker'),
            price: t('workspace.pricePerCoworker', { price }),
            stepper: { fewer: t('fewerCoworker', { app: name }), more: t('moreCoworker', { app: name }) },
        }
    }
    return {
        used: app.accounts > 0 ? t('workspace.connected', { accounts: app.accounts, slots }) : t('workspace.none'),
        price: t('workspace.price', { price }),
        stepper: { fewer: t('fewer', { app: name }), more: t('more', { app: name }) },
    }
}

// Slots given to one workspace, on its page of the console. The client connects up to that many
// accounts; the agency pays for what it gives.

type WorkspaceProAppsProps = {
    apps: WorkspaceProAppLine[]
    // Billed by hand by Rerun's team: the accounts go on its invoice, not on a Stripe subscription.
    manual?: boolean
    blockReason?: string
    onSave: (slots: ProAppSlots) => Promise<ConsoleResult>
}

export function WorkspaceProApps({ apps, manual = false, blockReason, onSave }: WorkspaceProAppsProps) {
    const t = useTranslations('organization.proApps')
    const money = useMoney()
    const saved = Object.fromEntries(apps.map(app => [app.slug, app.slots])) as ProAppSlots
    const draft = useDraft(saved, onSave)
    const monthlyCents = apps.reduce((sum, app) => sum + (draft.current[app.slug] ?? 0) * app.slotCents, 0)

    return (
        <Section
            title={t('title')}
            meta={monthlyCents > 0 ? t('perMonth', { amount: money(monthlyCents) }) : undefined}
            actions={<SaveActions dirty={draft.dirty} saving={draft.saving} blockReason={blockReason} onDiscard={draft.discard} onSave={draft.save} />}
        >
            <PanelList>
                {apps.map(app => {
                    const copy = appCopy(t, app, draft.current[app.slug], money(app.slotCents))
                    return (
                        <PanelRow
                            key={app.slug}
                            leading={<AppIcon slug={app.slug} size="md" />}
                            title={appInfo(app.slug).name}
                            description={
                                <>
                                    {copy.used}
                                    <span className="block">{copy.price}</span>
                                </>
                            }
                            actions={
                                <TooltipDisabledReason reason={blockReason}>
                                    <CountStepper
                                        value={draft.current[app.slug]}
                                        min={app.accounts}
                                        max={maxSlotsOf(app.slug)}
                                        disabled={!!blockReason}
                                        labels={copy.stepper}
                                        onChange={slots => draft.set({ ...draft.current, [app.slug]: slots })}
                                    />
                                </TooltipDisabledReason>
                            }
                        />
                    )
                })}
            </PanelList>
            <p className="pt-1 text-xs text-muted-foreground text-pretty">{t(manual ? 'workspace.hintManual' : 'workspace.hint')}</p>
            {draft.error && <p className="pt-2 text-sm text-destructive">{draft.error}</p>}
        </Section>
    )
}
