'use client'

import { useState } from 'react'

import { WEBHOOK_EVENT_GROUPS, type WebhookEventGroupId } from '@rerun/contracts'
import { useFieldSurface } from '@rerun/ui/forms'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Checkbox } from '@/components/ui/checkbox'
import { PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { ChevronRightIcon, SearchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WebhookBlock } from './WebhookBlock'

const tick = (all: boolean, some: boolean) => (all ? true : some ? 'indeterminate' : false)

const summaryKey = (event: string) => event.replace('.', '_')

// Stripe's picker: "Select all", then one fold per family with its count, each fold opening on
// "Select all <family> events" and the events by their id, with what triggers them. A search opens
// every family that has a match.
export function EventPicker({ selected, onChange, disabled = false }: { selected: string[]; onChange: (events: string[]) => void; disabled?: boolean }) {
    const t = useTranslations('dialogs.webhooks.events')
    const locale = useLocale()
    const surface = useFieldSurface('within')
    // "Select all runs events" reads lowercase in English; a German noun keeps its capital.
    const groupName = (label: string) => (locale.startsWith('en') ? label.toLowerCase() : label)
    const [open, setOpen] = useState<WebhookEventGroupId | null>(WEBHOOK_EVENT_GROUPS[0].id)
    const [query, setQuery] = useState('')
    const needle = query.trim().toLowerCase()
    const credits = useWorkspaceFeature('credits')
    const summary = (event: string) => t(`summaries.${!credits && event === 'run.skipped' ? 'run_skipped_no_credits' : summaryKey(event)}` as never)
    const offered = credits ? WEBHOOK_EVENT_GROUPS : WEBHOOK_EVENT_GROUPS.filter(group => group.id !== 'spend')
    const eventTypes: string[] = offered.flatMap(group => group.events)
    const groups = offered.map(group => ({ ...group, label: t(`groups.${group.id}`), shown: group.events.filter(event => !needle || `${event} ${summary(event)}`.toLowerCase().includes(needle)) })).filter(group => group.shown.length > 0)

    // What the webhook already listens to and is not offered here stays as it is.
    const hidden = selected.filter(event => !eventTypes.includes(event))
    const count = selected.length - hidden.length
    const everything = count === eventTypes.length
    const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter(event => event !== id) : [...selected, id])
    const toggleGroup = (ids: readonly string[]) => {
        const all = ids.every(id => selected.includes(id))
        onChange(all ? selected.filter(id => !ids.includes(id)) : [...new Set([...selected, ...ids])])
    }

    return (
        <div className="@container space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
                <label className="flex items-center gap-2.5">
                    <Checkbox size="sm" disabled={disabled} checked={tick(everything, count > 0)} onCheckedChange={() => onChange(everything ? hidden : [...hidden, ...eventTypes])} />
                    <span className="text-sm font-medium">{t('selectAll')}</span>
                </label>
                <span className="text-xs text-muted-foreground">{t('selectedCount', { count, total: eventTypes.length })}</span>
                <label className={cn('ms-auto flex h-8 w-full items-center gap-2 px-2.5 @md:w-52', surface)}>
                    <SearchIcon className="size-4 shrink-0 opacity-40" />
                    <input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => event.key === 'Enter' && event.preventDefault()} placeholder={t('search')} aria-label={t('search')} className="h-full w-full bg-transparent text-sm outline-hidden placeholder:text-muted-foreground" />
                </label>
            </div>

            <WebhookBlock>
                {groups.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t('noMatch', { query })}</p>}
                {groups.map(group => {
                    const expanded = !!needle || open === group.id
                    const count = group.events.filter(event => selected.includes(event)).length
                    const all = count === group.events.length
                    return (
                        <div key={group.id} className="group/row">
                            <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded && !needle ? null : group.id)} className={cn('flex w-full items-center ps-4 text-start', expanded ? 'bg-muted/60' : PANEL_ROW_HOVER)}>
                                <span className={cn('flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pe-3', PANEL_ROW_SEPARATOR)}>
                                    <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded ? 'rotate-90' : 'rtl:rotate-180')} />
                                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{group.label}</span>
                                    {count > 0 && (
                                        <Badge size="xs" tone="brand" glow={false} className="shrink-0">
                                            {t('groupSelected', { count })}
                                        </Badge>
                                    )}
                                    <span className="shrink-0 text-xs text-muted-foreground">{t('groupCount', { count: group.events.length })}</span>
                                </span>
                            </button>
                            {expanded && (
                                <div className="space-y-0.5 pt-1 pb-2">
                                    {!needle && (
                                        <label className="flex items-center gap-2.5 py-1.5 ps-10 pe-3">
                                            <Checkbox size="sm" disabled={disabled} checked={tick(all, count > 0)} onCheckedChange={() => toggleGroup(group.events)} />
                                            <span className="text-sm font-medium">{t('selectGroup', { group: groupName(group.label) })}</span>
                                        </label>
                                    )}
                                    {group.shown.map(event => (
                                        <label key={event} className="flex items-start gap-2.5 py-1.5 ps-10 pe-3">
                                            <Checkbox size="sm" disabled={disabled} checked={selected.includes(event)} onCheckedChange={() => toggle(event)} className="mt-[3px]" />
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-mono text-[13px] font-semibold break-all">{event}</span>
                                                <span className="block text-xs text-muted-foreground">{summary(event)}</span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>
                    )
                })}
            </WebhookBlock>
        </div>
    )
}
