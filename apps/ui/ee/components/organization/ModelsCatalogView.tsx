'use client'

import { effectiveCatalog, modelKeyErrorOf, type CatalogEntry, type OpenRouterModel, type OrganizationModels, type OrganizationModelSource, type RerunTier, type UpdateOrganizationModels } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useErrorText } from '@/hooks/useErrorText'
import { TriangleAlertIcon } from '@/lib/icons'
import { UnsavedChangesBar } from '@rerun/ui/forms'

import { ModelCatalog } from './ModelCatalog'
import { ModelKey } from './ModelKey'
import { Heading, Page, Section } from './parts'
import type { ConsoleResult } from './types'
import { useUnsavedGuard } from './useUnsavedGuard'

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
    const errorText = useErrorText()
    const [draft, setDraft] = useState(() => draftOf(models))
    const [saving, setSaving] = useState<'key' | 'remove' | 'settings' | null>(null)
    // A refusal of the key shows above the page, one of the settings in the bar that saves them.
    const [error, setError] = useState<{ of: 'key' | 'settings'; text: string } | null>(null)

    // A save, here or in another tab, brings the page the stored values: the draft starts again from them.
    const savedKey = JSON.stringify(draftOf(models))
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(draftOf(models))
    }
    const dirty = JSON.stringify(draft) !== savedKey
    const guard = useUnsavedGuard(dirty)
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
        if (!result.ok) setError({ of: kind === 'settings' ? 'settings' : 'key', text: errorText(result) })
        return result.ok
    }

    // Choosing the key with no key saved yet saves nothing: the key field asks for one first.
    const needsKey = draft.source === 'own_key' && models.keyHint === null

    const discard = () => {
        setDraft(draftOf(models))
        setError(null)
    }

    return (
        <>
            <Page width="max-w-3xl">
                <div className="space-y-10">
                    <div className="space-y-2">
                        <Heading title={t('title')} />
                        <p className="text-sm text-muted-foreground">{t('hint')}</p>
                    </div>
                    {error?.of === 'key' && (
                        <Alert variant="danger" animated={false} glow={false}>
                            <TriangleAlertIcon />
                            <AlertDescription>{error.text}</AlertDescription>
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
                <UnsavedChangesBar
                    dirty={dirty}
                    saving={saving === 'settings'}
                    error={error?.of === 'settings' ? error.text : null}
                    saveDisabled={capInvalid || needsKey}
                    disabledReason={blockReason}
                    onSave={() => void run('settings', { source: draft.source, catalog: draft.entries, monthlyCapUsd: cap })}
                    onDiscard={discard}
                />
            </Page>
            <ConfirmDialog open={guard.asking} onOpenChange={open => !open && guard.stay()} title={t('leave.title')} description={t('leave.description')} confirmLabel={t('leave.confirm')} cancelLabel={t('leave.stay')} onConfirm={guard.leave} />
        </>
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
