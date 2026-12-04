'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Badge, CountPip } from '@rerun/ui/primitives'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItemText, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import { arePaidAppsOffered } from '@/ee/lib/billing/plans'
import { FilterIcon, ShieldAlertIcon } from '@/lib/icons'
import type { CatalogFilters } from '@/lib/services/catalog-filters'
import { cn } from '@/lib/utils'
import { useSession } from '@/supabase/session/SessionProvider'

// Premium only filters something when the catalog holds paid apps: never on a self-hosted install, nor on a plan without them.
export function usePremiumFilterOffered(): boolean {
    const { workspace } = useSession()
    return useEnabledPaidApps().length > 0 && arePaidAppsOffered(workspace)
}

type CatalogSearchBarProps = {
    filters: CatalogFilters
    onFilters: (filters: CatalogFilters) => void
    premium: boolean
    // The search field of the catalog.
    children: ReactNode
}

// The search of an app catalog, with a Filter button next to it: its menu holds a checkbox for the direct apps and one for the premium ones.
export function CatalogSearchBar({ filters, onFilters, premium, children }: CatalogSearchBarProps) {
    const t = useTranslations('services.thirdParty')
    const activeCount = Number(filters.directOnly) + Number(premium && filters.premiumOnly)

    return (
        <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{children}</div>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label={t('filter')} className={cn('relative shrink-0', activeCount > 0 && 'border-brand/40 text-brand-text')}>
                        <FilterIcon className="size-3.5" />
                        <CountPip count={activeCount} className="absolute -top-1.5 -end-1.5 ring-background" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)]">
                    <DropdownMenuCheckboxItem indicator="checkbox" checked={filters.directOnly} onCheckedChange={directOnly => onFilters({ ...filters, directOnly: directOnly === true })} onSelect={event => event.preventDefault()} className="py-1.5">
                        <DropdownMenuItemText label={t('direct')} hint={t('directHint')} />
                    </DropdownMenuCheckboxItem>
                    {premium && (
                        <DropdownMenuCheckboxItem indicator="checkbox" checked={filters.premiumOnly} onCheckedChange={premiumOnly => onFilters({ ...filters, premiumOnly: premiumOnly === true })} onSelect={event => event.preventDefault()} className="py-1.5">
                            <DropdownMenuItemText label={t('premium')} hint={t('premiumHint')} />
                        </DropdownMenuCheckboxItem>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}

// Says that the filters, not the search, emptied the list, with a way back to every app.
export function FilteredOutNotice({ count, onClear }: { count: number; onClear: () => void }) {
    const t = useTranslations('services.thirdParty')

    return (
        <div className="flex flex-col items-center gap-1 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t('hiddenByFilter', { count })}</p>
            <Button variant="link" size="xs" onClick={onClear}>
                {t('clearFilters')}
            </Button>
        </div>
    )
}

// What an app of the catalog shows when its data goes through a third party. A tap opens the label too, without picking the app.
function ThirdPartyMark() {
    const t = useTranslations('services.thirdParty')
    const label = t('through', { name: 'Composio' })
    const [open, setOpen] = useState(false)

    return (
        <Tooltip open={open} onOpenChange={setOpen}>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    aria-label={label}
                    className="inline-flex shrink-0 rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={event => {
                        event.preventDefault()
                        event.stopPropagation()
                        setOpen(current => !current)
                    }}
                    onKeyDown={event => event.stopPropagation()}
                >
                    <ShieldAlertIcon className="size-3.5" />
                </button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    )
}

// The name of an app in a catalog row, with the Pro badge of a paid app and the mark of a third party.
export function CatalogAppTitle({ name, thirdParty, premium }: { name: string; thirdParty: boolean; premium: boolean }) {
    if (!thirdParty && !premium) return name
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{name}</span>
            {premium && (
                <Badge size="xs" tone="brand" glow={false}>
                    Pro
                </Badge>
            )}
            {thirdParty && <ThirdPartyMark />}
        </span>
    )
}
