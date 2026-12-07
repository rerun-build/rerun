'use client'

import type { CatalogEntry, OpenRouterModel, RerunTier } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'

import { ModelLogo } from '@/components/usage/usage-directory'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { PencilIcon, PlusIcon, Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { catalogEntryOf, modelOfEntry, useEntryText } from './model-catalog'
import { OpenRouterPicker } from './OpenRouterPicker'

type ModelCatalogProps = {
    entries: CatalogEntry[]
    openRouterModels: OpenRouterModel[]
    // The model each tier runs on Rerun's own models, shown on a tier the organization left alone.
    rerunModels: Record<RerunTier, string>
    // On the Rerun credit: the three Rerun levels only, on Rerun's models, nothing to add or change.
    lockedReason?: string
    disabledReason?: string
    onChange: (entries: CatalogEntry[]) => void
}

// The models an organization offers its workspaces, picked from OpenRouter's list.
export function ModelCatalog({ entries, openRouterModels, rerunModels, lockedReason, disabledReason, onChange }: ModelCatalogProps) {
    const [editing, setEditing] = useState<string | null>(null)
    const added = useMemo(() => new Set(entries.map(entry => modelOfEntry(entry, rerunModels))), [entries, rerunModels])
    const contextOf = (entry: CatalogEntry) => entry.contextLength ?? openRouterModels.find(model => model.id === modelOfEntry(entry, rerunModels))?.contextLength ?? null
    const reason = disabledReason ?? lockedReason

    const pick = (model: OpenRouterModel) => {
        const existing = entries.find(entry => entry.model === model.id && !entry.tier)
        if (existing) return onChange(entries.filter(entry => entry !== existing))
        const entry = catalogEntryOf(model, entries)
        onChange([...entries, entry])
        setEditing(entry.id)
    }
    const update = (next: CatalogEntry) => onChange(entries.map(entry => (entry.id === next.id ? next : entry)))
    const remove = (id: string) => {
        onChange(entries.filter(entry => entry.id !== id))
        if (editing === id) setEditing(null)
    }

    return (
        <div className="space-y-2">
            {entries.map(entry =>
                editing === entry.id ? (
                    <EntryForm key={entry.id} entry={entry} model={modelOfEntry(entry, rerunModels)} openRouterModels={openRouterModels} added={added} onChange={update} onDone={() => setEditing(null)} onRemove={entry.tier ? undefined : () => remove(entry.id)} />
                ) : (
                    <EntryRow key={entry.id} entry={entry} model={modelOfEntry(entry, rerunModels)} contextLength={contextOf(entry)} reason={reason} onEdit={() => setEditing(entry.id)} onRemove={() => remove(entry.id)} />
                ),
            )}
            <div className="pt-1">
                <AddButton openRouterModels={openRouterModels} added={added} reason={reason} onPick={pick} />
            </div>
        </div>
    )
}

function AddButton({ openRouterModels, added, reason, onPick }: { openRouterModels: OpenRouterModel[]; added: Set<string>; reason?: string; onPick: (model: OpenRouterModel) => void }) {
    const t = useTranslations('organization.models.catalog')
    const button = (
        <Button variant="outline" disabled={!!reason}>
            <PlusIcon />
            {t('add')}
        </Button>
    )
    if (reason) return <TooltipDisabledReason reason={reason}>{button}</TooltipDisabledReason>
    return (
        <OpenRouterPicker models={openRouterModels} added={added} onPick={onPick} align="start">
            {button}
        </OpenRouterPicker>
    )
}

function LevelBadge() {
    const t = useTranslations('organization.models.catalog')
    return (
        <Badge size="xs" tone="neutral" glow={false}>
            {t('level')}
        </Badge>
    )
}

function EntryActions({ entry, name, reason, onEdit, onRemove }: { entry: CatalogEntry; name: string; reason?: string; onEdit: () => void; onRemove: () => void }) {
    const t = useTranslations('organization.models.catalog')
    return (
        <div className="flex shrink-0 items-center gap-0.5">
            <TooltipDisabledReason reason={reason}>
                <Button variant="ghost" size="icon-sm" aria-label={t('edit', { name })} disabled={!!reason} onClick={onEdit}>
                    <PencilIcon />
                </Button>
            </TooltipDisabledReason>
            {!entry.tier && (
                <TooltipDisabledReason reason={reason}>
                    <Button variant="ghost" size="icon-sm" aria-label={t('remove', { name })} disabled={!!reason} onClick={onRemove}>
                        <Trash2Icon />
                    </Button>
                </TooltipDisabledReason>
            )}
        </div>
    )
}

function ContextLength({ value }: { value: number | null }) {
    const t = useTranslations('organization.models.catalog')
    const locale = useLocale()
    if (value === null) return null
    return <span className="shrink-0 tabular-nums">{t('context', { context: formatNumber(value, locale, { notation: 'compact' }) })}</span>
}

type EntryViewProps = { entry: CatalogEntry; model: string; contextLength: number | null; reason?: string; onEdit: () => void; onRemove: () => void }

function EntryRow({ entry, model, contextLength, ...actions }: EntryViewProps) {
    const t = useTranslations('organization.models.catalog')
    const { name, description } = useEntryText()(entry)
    return (
        <div className={cn('flex items-start gap-3 p-3', PANEL_CARD)}>
            <ModelLogo model={model} />
            <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{name}</span>
                    {entry.tier && <LevelBadge />}
                </div>
                <p className={cn('line-clamp-2 text-xs', description ? 'text-muted-foreground' : 'text-muted-foreground/60 italic')}>{description || t('noDescription')}</p>
                <p className="flex min-w-0 gap-2 text-[11px] text-muted-foreground">
                    <span className="truncate font-mono">{model}</span>
                    <ContextLength value={contextLength} />
                </p>
            </div>
            <EntryActions entry={entry} name={name} {...actions} />
        </div>
    )
}

type EntryFormProps = { entry: CatalogEntry; model: string; openRouterModels: OpenRouterModel[]; added: Set<string>; onChange: (entry: CatalogEntry) => void; onDone: () => void; onRemove?: () => void }

// One entry opened in place: the name and the line the clients read, and the OpenRouter model behind them.
function EntryForm({ entry, model, openRouterModels, added, onChange, onDone, onRemove }: EntryFormProps) {
    const t = useTranslations('organization.models.catalog')
    const text = useEntryText()(entry)
    const id = `catalog-${entry.id}`
    // A tier emptied of its own words goes back to Rerun's; a model of the organization needs a name.
    const nameMissing = !entry.tier && !entry.name?.trim()
    return (
        <div className={cn('space-y-4 p-4', PANEL_CARD, 'bg-background ring-1 ring-ring/20')}>
            <div className="flex flex-wrap items-center gap-3">
                <ModelLogo model={model} />
                <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs text-muted-foreground">{model}</p>
                    <p className="text-[11px] text-muted-foreground">{t('alias', { id: entry.id })}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {entry.tier && entry.model && (
                        <Button variant="ghost" size="sm" onClick={() => onChange({ ...entry, model: null, contextLength: null })}>
                            {t('useBuiltInModel')}
                        </Button>
                    )}
                    <OpenRouterPicker models={openRouterModels} added={added} onPick={model => onChange({ ...entry, model: model.id, contextLength: model.contextLength })}>
                        <Button variant="outline" size="sm">
                            {t('changeModel')}
                        </Button>
                    </OpenRouterPicker>
                </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                <Field label={t('name')} htmlFor={`${id}-name`}>
                    <Input id={`${id}-name`} value={entry.name ?? (entry.tier ? text.name : '')} maxLength={40} onChange={event => onChange({ ...entry, name: event.target.value || null })} />
                </Field>
                <Field label={t('description')} htmlFor={`${id}-description`}>
                    <Input id={`${id}-description`} value={entry.description ?? (entry.tier ? text.description : '')} maxLength={80} placeholder={t('descriptionPlaceholder')} onChange={event => onChange({ ...entry, description: event.target.value || null })} />
                </Field>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
                {onRemove && (
                    <Button variant="ghost" size="sm" onClick={onRemove}>
                        {t('removeShort')}
                    </Button>
                )}
                <Button size="sm" disabled={nameMissing} onClick={onDone}>
                    {t('done')}
                </Button>
            </div>
        </div>
    )
}
