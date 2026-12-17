'use client'

import { DetailBlock } from '@/components/connections/DetailBlock'
import { Input } from '@/components/ui/input'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { opencodeModelRows, pricePerMillion, type OpencodeModelRow } from '@/lib/engine/ai-sources'
import type { BoxConnection } from '@/lib/engine/types'
import { SearchIcon, StarIcon } from '@/lib/icons'
import type { OpencodePlan } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'

const SECTIONS = [
    { plan: 'go', title: 'goTitle', hint: 'goHint' },
    { plan: 'console', title: 'consoleTitle', hint: 'consoleHint' },
] as const satisfies readonly { plan: OpencodePlan; title: string; hint: string }[]

function matches(row: OpencodeModelRow, query: string): boolean {
    if (!query) return true
    const needle = query.toLowerCase()
    return row.label.toLowerCase().includes(needle) || row.id.toLowerCase().includes(needle)
}

function ModelRow({ row, isDefault, lockReason, onToggle }: { row: OpencodeModelRow; isDefault: boolean; lockReason?: string; onToggle: (on: boolean) => void }) {
    const t = useTranslations('connections')
    const locale = useLocale()
    const title = (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate">{row.label}</span>
            {isDefault && <StarIcon aria-label={t('models.defaultModel')} className="size-3 shrink-0 text-yellow-400 [&_polygon]:fill-current" />}
            <Badge size="xs" tone={row.free ? 'yellow' : row.plan === 'go' ? 'green' : 'cyan'} className="shrink-0">
                {row.free ? t('opencode.free') : row.plan === 'go' ? t('opencode.included') : t('opencode.credits')}
            </Badge>
            {row.isNew && (
                <Badge size="xs" tone="brand" className="shrink-0">
                    {t('opencode.new')}
                </Badge>
            )}
            {row.info && !row.info.images && (
                <Badge size="xs" tone="neutral" className="shrink-0">
                    {t('opencode.noVision')}
                </Badge>
            )}
        </span>
    )
    const description = row.unavailable ?? (row.plan === 'console' && row.info ? pricePerMillion(row.info.price, t, locale) : undefined)
    return <PanelToggle title={title} description={description} checked={row.enabled} disabledReason={lockReason} onCheckedChange={onToggle} />
}

type OpencodeModelsProps = {
    connection: BoxConnection
    // The workspace default when it sits on this connection, which can never be turned off.
    defaultModel: string | null
    onModelsChange: (models: string[]) => void
}

// OpenCode lists dozens of models over two catalogs, too many for the drag-and-drop zones: one
// switch per model, the Go ones first, a search across both.
export function OpencodeModels({ connection, defaultModel, onModelsChange }: OpencodeModelsProps) {
    const t = useTranslations('connections')
    const [query, setQuery] = useState('')
    const rows = useMemo(() => opencodeModelRows(connection, t), [connection, t])
    const enabledCount = rows.filter(row => row.enabled).length
    const trimmed = query.trim()

    const lockReason = (row: OpencodeModelRow): string | undefined => {
        if (row.id === defaultModel) return t('models.lockDefault')
        if (row.enabled && enabledCount === 1) return t('models.lockLast')
        return undefined
    }

    const toggle = (row: OpencodeModelRow, on: boolean) => {
        if (on === row.enabled) return
        onModelsChange(on ? [...connection.models, row.id] : connection.models.filter(id => id !== row.id))
    }

    return (
        <div className="space-y-4">
            <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label={t('opencode.search')} value={query} onChange={event => setQuery(event.target.value)} placeholder={t('opencode.search')} className="h-8 ps-8 text-xs" />
            </div>
            {SECTIONS.map(section => {
                const inPlan = rows.filter(row => row.plan === section.plan)
                const shown = inPlan.filter(row => matches(row, trimmed))
                if (trimmed && shown.length === 0) return null
                return (
                    <DetailBlock key={section.plan} title={t(`opencode.${section.title}`)}>
                        <p className="text-[11px] text-muted-foreground">{t(`opencode.${section.hint}`)}</p>
                        {shown.length === 0 ? (
                            <p className="rounded-md border border-dashed px-3 py-2.5 text-[11px] text-muted-foreground">{t('opencode.emptySection')}</p>
                        ) : (
                            <PanelList>
                                {shown.map(row => (
                                    <ModelRow key={row.id} row={row} isDefault={row.id === defaultModel} lockReason={lockReason(row)} onToggle={on => toggle(row, on)} />
                                ))}
                            </PanelList>
                        )}
                    </DetailBlock>
                )
            })}
            {trimmed && rows.every(row => !matches(row, trimmed)) && <p className="text-[11px] text-muted-foreground">{t('opencode.noMatch', { query: trimmed })}</p>}
        </div>
    )
}
