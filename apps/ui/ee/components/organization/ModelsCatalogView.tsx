'use client'

import { effectiveCatalog, modelKeyErrorOf, type CatalogEntry, type OpenRouterModel, type OrganizationModels, type OrganizationModelSource, type RerunTier, type UpdateOrganizationModels } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { TriangleAlertIcon } from '@/lib/icons'

import { ModelCatalog } from './ModelCatalog'
import { ModelKey } from './ModelKey'
import { Heading, Page, Section } from './parts'
import type { ConsoleResult } from './types'

type ModelsCatalogViewProps = {
    models: OrganizationModels
    // The model each tier runs on Rerun's own models.
    rerunModels: Record<RerunTier, string>
    openRouterModels: OpenRouterModel[]
    blockReason?: string
    onSave: (change: UpdateOrganizationModels) => Promise<ConsoleResult>
    // A section of the page below the models, saved on its own.
    after?: ReactNode
}

type Draft = { source: OrganizationModelSource; entries: CatalogEntry[]; cap: string }

const draftOf = (models: OrganizationModels): Draft => ({ source: models.source, entries: models.catalog, cap: models.monthlyCapUsd === null ? '' : String(models.monthlyCapUsd) })

// Where the coworkers of the organization's workspaces get their models, and which ones they pick from.
export function ModelsCatalogView({ models, rerunModels, openRouterModels, blockReason, onSave, after }: ModelsCatalogViewProps) {
    const t = useTranslations('organization.models')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [draft, setDraft] = useState(() => draftOf(models))
    const [saving, setSaving] = useState<'key' | 'remove' | 'settings' | null>(null)
    const [error, setError] = useState<string | null>(null)

    // A save, here or in another tab, brings the page the stored values: the draft starts again from them.
    const savedKey = JSON.stringify(draftOf(models))
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(draftOf(models))
    }
    const dirty = JSON.stringify(draft) !== savedKey
    const cap = draft.cap.trim() === '' ? null : Number(draft.cap)
    const capInvalid = cap !== null && !(cap > 0)
    const onCredit = draft.source === 'rerun_credit'
    // On the credit, the tiers on Rerun's models, under the names the organization gave them: what its clients see.
    const shownEntries = onCredit ? effectiveCatalog(draft.entries, false) : draft.entries
    const lockedReason = onCredit ? t('catalog.needsKey') : undefined

    async function run(kind: 'key' | 'remove' | 'settings', change: UpdateOrganizationModels): Promise<boolean> {
        setSaving(kind)
        setError(null)
        const result = await onSave(change)
        setSaving(null)
        if (!result.ok) setError(errorText(result))
        return result.ok
    }

    // Choosing the key with no key saved yet saves nothing: the key field asks for one first.
    const needsKey = draft.source === 'own_key' && models.keyHint === null

    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <div className="space-y-2">
                    <Heading
                        title={t('title')}
                        actions={
                            <TooltipDisabledReason reason={blockReason}>
                                <Button loading={saving === 'settings'} disabled={!!blockReason || !dirty || capInvalid || needsKey} onClick={() => void run('settings', { source: draft.source, catalog: draft.entries, monthlyCapUsd: cap })}>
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

                {!onCredit && (
                    <Section title={t('key.title')}>
                        <div className="pt-4">
                            <ModelKey
                                scope="organization"
                                state={{ hint: models.keyHint, error: modelKeyErrorOf(models.keyError) }}
                                disabledReason={blockReason}
                                saving={saving === 'key' || saving === 'remove' ? saving : null}
                                onSave={key => run('key', { key, ...(models.source === 'own_key' ? {} : { source: 'own_key' }) })}
                                onRemove={() => void run('remove', { key: null })}
                            />
                        </div>
                    </Section>
                )}

                <Section title={t('catalog.title')} meta={shownEntries.length}>
                    <div className="space-y-4 pt-4">
                        <p className="text-sm text-muted-foreground">{onCredit ? t('catalog.lockedHint') : t('catalog.hint')}</p>
                        <ModelCatalog
                            entries={shownEntries}
                            openRouterModels={openRouterModels}
                            rerunModels={rerunModels}
                            lockedReason={lockedReason}
                            disabledReason={blockReason}
                            onChange={entries => setDraft({ ...draft, entries })}
                        />
                    </div>
                </Section>

                {!onCredit && (
                    <Section title={t('cap.title')}>
                        <div className="pt-4">
                            <Field label={t('cap.defaultLabel')} htmlFor="organization-model-cap" helperText={t('cap.defaultHelper')} error={capInvalid ? t('cap.invalid') : undefined}>
                                <Input id="organization-model-cap" inputMode="decimal" placeholder={t('cap.none')} value={draft.cap} disabled={!!blockReason} onChange={event => setDraft({ ...draft, cap: event.target.value })} />
                            </Field>
                        </div>
                    </Section>
                )}
                {after}
            </div>
        </Page>
    )
}

// The page while it loads: its heading, the two sources side by side, then the catalogue's rows.
export function ModelsSkeleton() {
    const t = useTranslations('organization.models')
    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <div className="space-y-2">
                    <Heading title={t('title')} />
                    <p className="text-sm text-muted-foreground">{t('hint')}</p>
                </div>
                <div className="space-y-4">
                    <Skeleton className="h-4 w-24" />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Skeleton className="h-[4.5rem] rounded-lg" />
                        <Skeleton className="h-[4.5rem] rounded-lg" />
                    </div>
                </div>
                <div className="space-y-4">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-3/4" />
                    {Array.from({ length: 4 }, (_, row) => (
                        <Skeleton key={row} className="h-20 w-full rounded-lg" />
                    ))}
                </div>
            </div>
        </Page>
    )
}
