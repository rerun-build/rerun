'use client'

import { SERVICE_CATEGORIES, type ServiceCategory } from '@rerun/contracts'
import { Glide, ScrollFade } from '@rerun/ui/primitives'
import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { CatalogSearchBar } from '@/components/services/ThirdPartyFilter'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CompassIcon, LockKeyholeIcon, PlusIcon, SearchIcon } from '@/lib/icons'
import type { CatalogFilters } from '@/lib/services/catalog-filters'
import { resolveServiceIcon } from '@/lib/services/icons'
import { cn } from '@/lib/utils'
import type { VaultCatalogApp } from '@/lib/vault/types'

// What the side of the Vault opens: the catalog to discover, the accounts it holds, or one category.
export type VaultSection = 'discover' | 'installed' | ServiceCategory

type AsideProps = {
    // Null while a page of its own is open (an account, the custom forms): no row is current.
    section: VaultSection | null
    onSection: (section: VaultSection) => void
    query: string
    onQuery: (query: string) => void
    filters: CatalogFilters
    onFilters: (filters: CatalogFilters) => void
    premium: boolean
    installed: number
    catalog: VaultCatalogApp[] | null
    custom: boolean
    onCustom: () => void
    addReason?: string
}

const ROW = 'relative flex w-full min-w-0 shrink-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start text-sm transition-colors ease-standard duration-(--motion-fast)'
const rowTone = (active: boolean) => (active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')

// The side of the Vault, like the Settings: search on top, the accounts it holds, then every category
// of the catalog with how many apps it has. On a narrow dialog it lies across the top and scrolls.
export function VaultAppsAside({ section, onSection, query, onQuery, filters, onFilters, premium, installed, catalog, custom, onCustom, addReason }: AsideProps) {
    const t = useTranslations('vault')
    const tServices = useTranslations('services')
    const counts = useMemo(() => {
        const byCategory = new Map<string, number>()
        for (const app of catalog ?? []) byCategory.set(app.category, (byCategory.get(app.category) ?? 0) + 1)
        return byCategory
    }, [catalog])
    const categories = SERVICE_CATEGORIES.filter(category => (counts.get(category) ?? 0) > 0)
    const searching = query.trim().length > 0
    const row = (value: VaultSection, label: string, icon: ReactNode, count: number | null) => {
        const active = !searching && section === value
        return (
            <button key={value} type="button" data-glide-row={active ? undefined : ''} aria-current={active ? 'page' : undefined} onClick={() => onSection(value)} className={cn(ROW, rowTone(active), '@max-2xl:w-auto')}>
                {icon}
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {count !== null && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
            </button>
        )
    }
    const customButton = (className: string) => (
        <TooltipDisabledReason reason={addReason} className={className}>
            <Button size="sm" variant="outline" className={cn('w-full', custom && 'bg-accent')} aria-pressed={custom} disabled={!!addReason} onClick={onCustom}>
                <PlusIcon />
                {t('apps.custom')}
            </Button>
        </TooltipDisabledReason>
    )

    return (
        <nav aria-label={t('title')} className="flex min-h-0 flex-col border-b bg-muted/30 @2xl:border-e @2xl:border-b-0">
            <div className="shrink-0 p-2">
                <CatalogSearchBar filters={filters} onFilters={onFilters} premium={premium}>
                    <div className="relative">
                        <SearchIcon className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input value={query} onChange={event => onQuery(event.target.value)} placeholder={t('apps.search')} aria-label={t('apps.search')} className="h-9 ps-8" />
                    </div>
                </CatalogSearchBar>
            </div>
            <ScrollFade className="min-h-0 flex-1 @max-2xl:hidden">
                <div className="relative flex flex-col gap-0.5 p-2 pt-1">
                    <Glide className="bg-accent/40" />
                    {row('discover', t('apps.discover'), <Icon icon={CompassIcon} size="sm" />, null)}
                    {installed > 0 && row('installed', t('apps.installed'), <Icon icon={LockKeyholeIcon} size="sm" />, installed)}
                    <p className="px-2 pt-4 pb-1 text-xs font-medium text-muted-foreground">{t('apps.categories')}</p>
                    {catalog === null ? <CategoriesSkeleton /> : categories.map(category => row(category, tServices(`categories.${category}`), <Icon icon={resolveServiceIcon(null, category)} size="sm" />, counts.get(category) ?? 0))}
                </div>
            </ScrollFade>
            <div className="relative flex items-center gap-1 overflow-x-auto px-2 pb-2 @2xl:hidden">
                <Glide className="bg-accent/40" />
                {row('discover', t('apps.discover'), null, null)}
                {installed > 0 && row('installed', t('apps.installed'), null, installed)}
                {categories.map(category => row(category, tServices(`categories.${category}`), null, counts.get(category) ?? 0))}
                {customButton('shrink-0')}
            </div>
            <div className="shrink-0 border-t p-2 @max-2xl:hidden">{customButton('w-full')}</div>
        </nav>
    )
}

function CategoriesSkeleton() {
    return Array.from({ length: 7 }, (_, at) => (
        <div key={at} className="flex items-center gap-3 px-2 py-1.5">
            <Skeleton className="size-7 rounded-md" />
            <Skeleton className="h-3.5 w-24" />
        </div>
    ))
}
