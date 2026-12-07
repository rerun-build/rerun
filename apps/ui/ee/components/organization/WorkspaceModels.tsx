'use client'

import type { CatalogEntry, ModelKeyState, RerunTier, UpdateWorkspaceModels, WorkspaceModelSettings } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { Badge } from '@rerun/ui/primitives'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { ModelLogo } from '@/components/usage/usage-directory'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { loadWorkspaceModelsAction, saveWorkspaceModelsAction } from '@/ee/actions/organization.actions'
import { allowedEntries, defaultEntry } from '@/ee/lib/llm/workspace-model-route'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { WorkspaceModelsView as WorkspaceModelsData } from '@/ee/services/organization-workspace-models.service'
import { useErrorText } from '@/hooks/useErrorText'
import type { ActionFailure } from '@/lib/i18n/action-error'
import { cn } from '@/lib/utils'

import { ModelKey } from './ModelKey'
import { modelOfEntry, useEntryText } from './model-catalog'
import { Section } from './parts'

type WorkspaceModelsViewProps = {
    catalog: CatalogEntry[]
    rerunModels: Record<RerunTier, string>
    // The organization's monthly cap, what a workspace following its defaults gets.
    defaultCapUsd: number | null
    // Null: the workspace follows the organization's defaults.
    settings: WorkspaceModelSettings | null
    keyState: ModelKeyState
    spentThisMonthUsd: number
    // Whether a key pays for its models, its own or the organization's: only then does a cap hold them.
    onKey: boolean
    saving: 'settings' | 'key' | 'remove' | null
    error?: string | null
    blockReason?: string
    onSave: (settings: WorkspaceModelSettings | null) => void
    onSaveKey: (key: string) => Promise<boolean>
    onRemoveKey: () => void
}

type Draft = { allowed: string[]; defaultModel: string | null; cap: string } | null

// Only the models the catalogue still holds, as the hub reads them (`allowedEntries`).
function draftOf(settings: WorkspaceModelSettings | null, catalog: CatalogEntry[]): Draft {
    if (!settings) return null
    return { allowed: allowedEntries({ catalog, settings }).map(entry => entry.id), defaultModel: defaultEntry({ catalog, settings })?.id ?? null, cap: settings.monthlyCapUsd === null ? '' : String(settings.monthlyCapUsd) }
}

// The models of one workspace: the organization's defaults, or a list, a default model and a cap of its
// own. Its own OpenRouter key stands apart: a workspace may follow the defaults and pay with its key.
export function WorkspaceModelsView({ catalog, rerunModels, defaultCapUsd, settings, keyState, spentThisMonthUsd, onKey, saving, error, blockReason, onSave, onSaveKey, onRemoveKey }: WorkspaceModelsViewProps) {
    const t = useTranslations('organization.models.workspace')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const saved = draftOf(settings, catalog)
    const [draft, setDraft] = useState<Draft>(saved)
    // A save brings the stored settings back: the draft starts again from them.
    const savedKey = JSON.stringify(saved)
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(saved)
    }
    const dirty = JSON.stringify(draft) !== savedKey
    const usd = (value: number) => formatNumber(value, locale, { style: 'currency', currency: 'USD' })
    const cap = draft ? (draft.cap.trim() === '' ? null : Number(draft.cap)) : defaultCapUsd
    const capInvalid = draft !== null && cap !== null && !(cap > 0)
    const disabled = !!blockReason

    const save = () => {
        if (!draft) return onSave(null)
        const everything = draft.allowed.length === catalog.length
        onSave({ allowed: everything ? null : draft.allowed, defaultModel: draft.defaultModel, monthlyCapUsd: cap })
    }

    const ownSettings = () => ({ allowed: catalog.map(entry => entry.id), defaultModel: defaultEntry({ catalog, settings: null })?.id ?? null, cap: defaultCapUsd === null ? '' : String(defaultCapUsd) })

    return (
        <Section
            title={t('title')}
            actions={
                dirty && (
                    <>
                        <Button variant="ghost" size="sm" disabled={saving === 'settings'} onClick={() => setDraft(saved)}>
                            {t('discard')}
                        </Button>
                        <Button size="sm" loading={saving === 'settings'} disabled={capInvalid || draft?.allowed.length === 0} onClick={save}>
                            {tCommon('save')}
                        </Button>
                    </>
                )
            }
        >
            <div className="space-y-6 pt-4">
                {error && <p className="text-sm text-destructive">{error}</p>}
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-48">
                        <p className="text-sm font-medium">{t('useDefaults')}</p>
                        <p className="text-sm text-muted-foreground">
                            {t.rich('useDefaultsHint', {
                                link: chunks => (
                                    <Link href={CONSOLE_SECTIONS.models ?? '#'} className="underline underline-offset-2 hover:text-foreground">
                                        {chunks}
                                    </Link>
                                ),
                            })}
                        </p>
                    </div>
                    <TooltipDisabledReason reason={blockReason}>
                        <Switch aria-label={t('useDefaults')} checked={draft === null} disabled={disabled} onCheckedChange={on => setDraft(on ? null : ownSettings())} />
                    </TooltipDisabledReason>
                </div>

                {draft !== null && <AllowedRows catalog={catalog} rerunModels={rerunModels} draft={draft} disabled={disabled} onChange={setDraft} />}

                {onKey && (
                    <CapAndSpend
                        value={draft === null ? (defaultCapUsd === null ? '' : String(defaultCapUsd)) : draft.cap}
                        helper={draft === null ? t('capFollows') : t('capHelper')}
                        error={capInvalid ? t('capInvalid') : undefined}
                        disabled={disabled || draft === null}
                        onChange={value => draft && setDraft({ ...draft, cap: value })}
                        spent={usd(spentThisMonthUsd)}
                        cap={cap === null || capInvalid ? null : usd(cap)}
                        ratio={cap && cap > 0 ? spentThisMonthUsd / cap : null}
                    />
                )}

                <div className="space-y-3 border-t border-border pt-5">
                    <div>
                        <p className="text-sm font-medium">{t('key.title')}</p>
                        <p className="text-sm text-muted-foreground">{t(keyState.hint ? 'key.onOwn' : 'key.onOrganization')}</p>
                    </div>
                    <ModelKey scope="workspace" state={keyState} disabledReason={blockReason} saving={saving === 'key' || saving === 'remove' ? saving : null} onSave={onSaveKey} onRemove={onRemoveKey} />
                </div>
            </div>
        </Section>
    )
}

type AllowedProps = { catalog: CatalogEntry[]; rerunModels: Record<RerunTier, string>; draft: NonNullable<Draft>; disabled: boolean; onChange: (draft: NonNullable<Draft>) => void }

// The default stays among the allowed models: taken out of them, it moves to the first one left.
function withAllowed(draft: NonNullable<Draft>, allowed: string[]): NonNullable<Draft> {
    const defaultModel = draft.defaultModel && allowed.includes(draft.defaultModel) ? draft.defaultModel : (allowed[0] ?? null)
    return { ...draft, allowed, defaultModel }
}

// Every model of the catalogue on its own line: a box to allow it, the default named on its line.
function AllowedRows({ catalog, rerunModels, draft, disabled, onChange }: AllowedProps) {
    const t = useTranslations('organization.models.workspace')
    const textOf = useEntryText()
    return (
        <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{t('allowedCount', { count: draft.allowed.length, total: catalog.length })}</p>
            <ul className="divide-y divide-border rounded-md border border-border">
                {catalog.map(entry => {
                    const allowed = draft.allowed.includes(entry.id)
                    const isDefault = draft.defaultModel === entry.id
                    const { name, description } = textOf(entry)
                    return (
                        <li key={entry.id} className={cn('flex items-center gap-3 px-3 py-2.5', !allowed && 'text-muted-foreground')}>
                            <Checkbox size="sm" aria-label={t('allow', { name })} checked={allowed} disabled={disabled} onCheckedChange={on => onChange(withAllowed(draft, on === true ? [...draft.allowed, entry.id] : draft.allowed.filter(id => id !== entry.id)))} />
                            <ModelLogo model={modelOfEntry(entry, rerunModels)} small />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">{name}</span>
                                {description && <span className="block truncate text-xs text-muted-foreground">{description}</span>}
                            </span>
                            {isDefault ? (
                                <Badge size="xs" tone="brand" glow={false}>
                                    {t('default')}
                                </Badge>
                            ) : (
                                allowed && (
                                    <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" disabled={disabled} onClick={() => onChange({ ...draft, defaultModel: entry.id })}>
                                        {t('makeDefault')}
                                    </Button>
                                )
                            )}
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}

type CapAndSpendProps = {
    value: string
    helper: string
    error?: string
    disabled: boolean
    onChange: (value: string) => void
    spent: string
    cap: string | null
    // Spent over cap, null without a cap.
    ratio: number | null
}

// The monthly cap of the workspace, and beside it, at the height of its field, what it spent of it this month.
function CapAndSpend({ value, helper, error, disabled, onChange, spent, cap, ratio }: CapAndSpendProps) {
    const t = useTranslations('organization.models.workspace')
    const tone = ratio !== null && ratio >= 1 ? 'destructive' : ratio !== null && ratio >= 0.8 ? 'warning' : 'brand'
    const bar = ratio !== null && <Progress size="md" tone={tone} label={t('spentLabel')} value={ratio * 100} className="min-w-16 flex-1" />
    return (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:grid-cols-2">
            <Field label={t('cap')} htmlFor="workspace-model-cap" helperText={helper} error={error}>
                <Input id="workspace-model-cap" inputMode="decimal" placeholder={t('noCap')} value={value} disabled={disabled} aria-invalid={!!error} onChange={event => onChange(event.target.value)} />
            </Field>
            <Field label={t('spentLabel')}>
                <div className="flex h-10 items-center gap-3">
                    <span className="shrink-0 text-sm font-medium tabular-nums">{cap ? t('spentOf', { spent, cap }) : spent}</span>
                    {bar}
                </div>
            </Field>
        </div>
    )
}

type Loaded = { models: WorkspaceModelsData; rerunModels: Record<RerunTier, string> }

// The section on the page of a workspace: read when the page opens, saved where it is changed.
export function WorkspaceModels({ workspaceId, blockReason }: { workspaceId: number; blockReason?: string }) {
    const t = useTranslations('organization.models.workspace')
    const errorText = useErrorText()
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [loadFailure, setLoadFailure] = useState<ActionFailure | null>(null)
    const [saving, setSaving] = useState<'settings' | 'key' | 'remove' | null>(null)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        void loadWorkspaceModelsAction(workspaceId).then(result => {
            if (cancelled) return
            if (!result.ok) return setLoadFailure(result)
            setLoaded({ models: result.models, rerunModels: result.rerunModels })
        })
        return () => {
            cancelled = true
        }
    }, [workspaceId])

    async function save(kind: 'settings' | 'key' | 'remove', change: UpdateWorkspaceModels): Promise<boolean> {
        setSaving(kind)
        setError(null)
        const result = await saveWorkspaceModelsAction(workspaceId, change)
        setSaving(null)
        if (!result.ok) {
            setError(errorText(result))
            return false
        }
        setLoaded(current => current && { ...current, models: result.models })
        return true
    }

    if (!loaded)
        return (
            <Section title={t('title')}>
                <div className="pt-4">{loadFailure ? <p className="text-sm text-destructive">{errorText(loadFailure)}</p> : <WorkspaceModelsSkeleton />}</div>
            </Section>
        )
    const { models, rerunModels } = loaded
    return (
        <WorkspaceModelsView
            catalog={models.catalog}
            rerunModels={rerunModels}
            defaultCapUsd={models.defaultCapUsd}
            settings={models.settings}
            keyState={{ hint: models.keyHint, error: models.keyError }}
            spentThisMonthUsd={models.spentThisMonthUsd}
            onKey={models.onKey}
            saving={saving}
            error={error}
            blockReason={blockReason}
            onSave={settings => void save('settings', { settings })}
            onSaveKey={key => save('key', { key })}
            onRemoveKey={() => void save('remove', { key: null })}
        />
    )
}

// The section while it loads: its switch, then a few model lines.
function WorkspaceModelsSkeleton() {
    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between gap-6">
                <div className="space-y-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-48" />
                </div>
                <Skeleton className="h-5 w-9 rounded-full" />
            </div>
            <div className="space-y-2">
                {Array.from({ length: 3 }, (_, row) => (
                    <Skeleton key={row} className="h-12 w-full rounded-md" />
                ))}
            </div>
        </div>
    )
}
