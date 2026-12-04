'use client'

import { RERUN_TIERS, type OrganizationModels, type OrganizationModelSource, type OrganizationModelTiers, type RerunTier, type UpdateOrganizationModels } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { TriangleAlertIcon } from '@/lib/icons'

import { Heading, Page, Section } from './parts'
import type { ConsoleResult, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'

type ModelsViewProps = {
    models: OrganizationModels
    // The model each tier runs on Rerun's credit, shown where the organization picked none.
    rerunModels: Record<RerunTier, string>
    block: WriteBlock | null
    onSave: (change: UpdateOrganizationModels) => Promise<ConsoleResult>
}

type Draft = { source: OrganizationModelSource; tiers: Record<RerunTier, string>; cap: string }

function draftOf(models: OrganizationModels): Draft {
    return { source: models.source, tiers: Object.fromEntries(RERUN_TIERS.map(tier => [tier, models.tiers[tier] ?? ''])) as Record<RerunTier, string>, cap: models.monthlyCapUsd === null ? '' : String(models.monthlyCapUsd) }
}

// Where the coworkers of the organization's workspaces get their models: the Rerun credit, or the
// organization's own OpenRouter key, with the model behind each tier and a monthly cap per workspace.
export function ModelsView({ models, rerunModels, block, onSave }: ModelsViewProps) {
    const t = useTranslations('organization.models')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const blockReason = useBlockReason(block)
    const [draft, setDraft] = useState(() => draftOf(models))
    const [key, setKey] = useState('')
    const [saving, setSaving] = useState<'key' | 'settings' | 'remove' | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)

    const savedKey = JSON.stringify(draftOf(models))
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(draftOf(models))
    }
    const dirty = JSON.stringify(draft) !== savedKey
    const cap = draft.cap.trim() === '' ? null : Number(draft.cap)
    const capInvalid = cap !== null && !(cap > 0)

    async function run(kind: 'key' | 'settings' | 'remove', change: UpdateOrganizationModels) {
        setSaving(kind)
        setError(null)
        const result = await onSave(change)
        setSaving(null)
        if (!result.ok) return setError(errorText(result))
        if (kind === 'key') setKey('')
    }

    const saveKey = (event: FormEvent) => {
        event.preventDefault()
        if (key.trim()) void run('key', { key: key.trim() })
    }
    const saveSettings = () => {
        const tiers = Object.fromEntries(RERUN_TIERS.map(tier => [tier, draft.tiers[tier].trim() || null])) as OrganizationModelTiers
        void run('settings', { source: draft.source, tiers, monthlyCapUsd: cap })
    }

    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <div className="space-y-2">
                    <Heading
                        title={t('title')}
                        meta={blockReason}
                        actions={
                            <TooltipDisabledReason reason={blockReason}>
                                <Button loading={saving === 'settings'} disabled={!!blockReason || !dirty || capInvalid} onClick={saveSettings}>
                                    {tCommon('save')}
                                </Button>
                            </TooltipDisabledReason>
                        }
                    />
                    <p className="text-sm text-muted-foreground">{t('hint')}</p>
                </div>
                {error && (
                    <Alert variant="danger" animated={false} glow={false}>
                        <TriangleAlertIcon />
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                {models.keyError && (
                    <Alert variant="warning" animated={false} glow={false}>
                        <TriangleAlertIcon />
                        <AlertDescription>{t(`keyError.${models.keyError === 'out_of_funds' ? 'outOfFunds' : 'refused'}`)}</AlertDescription>
                    </Alert>
                )}

                <Section title={t('source.title')}>
                    <div className="pt-4">
                        <ChoiceCards
                            label={t('source.title')}
                            value={draft.source}
                            disabled={!!blockReason}
                            onChange={source => setDraft({ ...draft, source })}
                            options={[
                                { value: 'rerun_credit', label: t('source.rerunCredit.label'), summary: t('source.rerunCredit.summary') },
                                { value: 'own_key', label: t('source.ownKey.label'), summary: t('source.ownKey.summary') },
                            ]}
                        />
                    </div>
                </Section>

                <Section title={t('key.title')}>
                    <form onSubmit={saveKey} className="space-y-3 pt-4">
                        {models.keyHint && <p className="text-sm text-muted-foreground">{t('key.current', { hint: models.keyHint })}</p>}
                        <Field label={models.keyHint ? t('key.replace') : t('key.label')} htmlFor="organization-model-key" helperText={t('key.helper')}>
                            <Input id="organization-model-key" type="password" autoComplete="off" placeholder="sk-or-v1-…" value={key} disabled={!!blockReason} onChange={event => setKey(event.target.value)} />
                        </Field>
                        <div className="flex flex-wrap gap-2">
                            <TooltipDisabledReason reason={blockReason}>
                                <Button type="submit" variant="outline" loading={saving === 'key'} disabled={!!blockReason || !key.trim()}>
                                    {t('key.save')}
                                </Button>
                            </TooltipDisabledReason>
                            {models.keyHint && (
                                <TooltipDisabledReason reason={blockReason}>
                                    <Button type="button" variant="ghost" loading={saving === 'remove'} disabled={!!blockReason} onClick={() => setConfirmingRemoval(true)}>
                                        {t('key.remove')}
                                    </Button>
                                </TooltipDisabledReason>
                            )}
                        </div>
                    </form>
                </Section>

                <Section title={t('tiers.title')}>
                    <div className="space-y-4 pt-4">
                        <p className="text-sm text-muted-foreground">{t('tiers.hint')}</p>
                        {RERUN_TIERS.map(tier => (
                            <Field key={tier} label={t(`tiers.${tier}`)} htmlFor={`organization-model-${tier}`}>
                                <Input id={`organization-model-${tier}`} placeholder={rerunModels[tier]} value={draft.tiers[tier]} disabled={!!blockReason} onChange={event => setDraft({ ...draft, tiers: { ...draft.tiers, [tier]: event.target.value } })} />
                            </Field>
                        ))}
                    </div>
                </Section>

                <Section title={t('cap.title')}>
                    <div className="pt-4">
                        <Field label={t('cap.label')} htmlFor="organization-model-cap" helperText={t('cap.helper')} error={capInvalid ? t('cap.invalid') : undefined}>
                            <Input id="organization-model-cap" inputMode="decimal" placeholder={t('cap.none')} value={draft.cap} disabled={!!blockReason} onChange={event => setDraft({ ...draft, cap: event.target.value })} />
                        </Field>
                    </div>
                </Section>
            </div>
            <ConfirmDialog open={confirmingRemoval} onOpenChange={setConfirmingRemoval} title={t('key.removeConfirm.title')} description={t('key.removeConfirm.description')} confirmLabel={t('key.remove')} onConfirm={() => void run('remove', { key: null })} />
        </Page>
    )
}

export function ModelsSkeleton() {
    const t = useTranslations('organization.models')
    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <div className="space-y-2">
                    <Heading title={t('title')} />
                    <p className="text-sm text-muted-foreground">{t('hint')}</p>
                </div>
                {[2, 1, 3, 1].map((rows, index) => (
                    <div key={index} className="space-y-3">
                        <Skeleton className="h-4 w-32" />
                        {Array.from({ length: rows }, (_, row) => (
                            <Skeleton key={row} className="h-10 w-full rounded-lg" />
                        ))}
                    </div>
                ))}
            </div>
        </Page>
    )
}
