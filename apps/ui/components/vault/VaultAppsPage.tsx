'use client'

import { isBrandIconSrc, SERVICE_CATEGORIES, type ServiceCategory } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem, Marquee, MOTION } from '@rerun/ui/motion'
import { AppCoin } from '@rerun/ui/new-agent'
import { ScrollFade, StatusDot } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslations } from 'next-intl'

import { CatalogAppTitle } from '@/components/services/ThirdPartyFilter'
import { isPremiumApp } from '@/lib/services/catalog-filters'
import { UsagePriceLabel } from './UsagePriceLabel'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { ShaderBand, BRAND_BAND_COLORS } from '@/components/ui/shader-band'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useLoadMoreOnScroll } from '@/hooks/useLoadMoreOnScroll'
import { ArrowRightIcon, PlusIcon } from '@/lib/icons'
import { serviceIconProps } from '@/lib/services/icons'
import { cn } from '@/lib/utils'
import type { VaultCatalogApp } from '@/lib/vault/types'
import { VaultCoworkerFaces, type VaultUsage } from './VaultCoworkerFaces'

type IconSize = 'xs' | 'sm' | 'md'

// One thing the Vault holds: an app account (paid ones included), an MCP server or a secret. `app` is
// what it is, `account` which one: the name it was given, else the one its sign-in reported.
export type VaultListItem = {
    key: string
    group: 'apps' | 'others'
    appKey: string
    app: string
    account: string | undefined
    kindLabel?: string
    icon: (size: IconSize) => ReactNode
    status: ReactNode
    // Signed out, not set up, or broken since: the account needs a person.
    attention: boolean
    usage: VaultUsage
    onOpen: () => void
}

// What every tile of the catalog needs: the accounts the Vault holds of each app, and how to add one.
// `addReason`: why this member cannot add an app, on every Connect button.
export type AppsProps = { accountsOf: Map<string, VaultListItem[]>; onConnect: (app: VaultCatalogApp) => void; addReason?: string }

type DiscoverProps = Omit<AppsProps, 'accountsOf'> & {
    catalog: VaultCatalogApp[] | null
    connected: VaultListItem[]
    onCategory: (category: ServiceCategory) => void
}

// A category shows this many apps on Discover, then the tile that opens it whole.
const SECTION_PREVIEW = 5

// The catalog is read whole but drawn a page at a time: a few hundred tiles mounted at once froze the
// page on modest machines (RER-1004).
const TILES_PAGE = 60

// The look of the kit's lists: one grey block without a border, a fade from its top-left corner on hover.
const TILE = 'rounded-xl bg-muted/50'
const TILE_HOVER = 'bg-linear-to-br from-transparent to-transparent transition-colors ease-standard duration-(--motion-fast) hover:from-accent'
const TILES = 'grid grid-cols-1 gap-2 @xl:grid-cols-2'

// Discover, the Vault's first page: the apps Rerun puts first, then a few apps of each category and the way into it.
export function VaultDiscover({ catalog, connected, onCategory, ...props }: DiscoverProps) {
    const t = useTranslations('vault')
    const accountsOf = useMemo(() => groupByApp(connected), [connected])
    const byCategory = useMemo(() => groupByCategory(catalog ?? []), [catalog])
    const featured = useMemo(() => featuredApps(catalog ?? []), [catalog])
    const apps = { accountsOf, ...props }

    return (
        <ScrollFade className="@container min-h-0 flex-1">
            <div className="flex flex-col gap-6 p-4">
                {catalog === null ? (
                    <TilesSkeleton />
                ) : (
                    <>
                        {featured.length > 0 && (
                            <section className="flex flex-col gap-2.5">
                                <h3 className="text-sm font-medium text-foreground">{t('apps.featured')}</h3>
                                <Tiles apps={featured} {...apps} />
                            </section>
                        )}
                        {byCategory.map(([category, members]) => (
                            <CategorySection key={category} category={category} apps={members} onCategory={onCategory} {...apps} />
                        ))}
                    </>
                )}
            </div>
        </ScrollFade>
    )
}

// The title opens the whole category, and so does the last tile, for a screen with no pointer.
function CategorySection({ category, apps, onCategory, ...props }: AppsProps & { category: ServiceCategory; apps: VaultCatalogApp[]; onCategory: (category: ServiceCategory) => void }) {
    const tServices = useTranslations('services')
    const open = () => onCategory(category)
    return (
        <section className="flex flex-col gap-2.5">
            <h3>
                <button type="button" onClick={open} className="group/title flex items-center gap-2 text-start text-sm font-medium text-foreground">
                    {tServices(`categories.${category}`)}
                    <span className="font-normal text-muted-foreground tabular-nums">{apps.length}</span>
                    <ArrowRightIcon className="size-3.5 -translate-x-1 text-muted-foreground opacity-0 transition-[opacity,translate] ease-standard duration-(--motion-fast) group-hover/title:translate-x-0 group-hover/title:opacity-100 group-focus-visible/title:translate-x-0 group-focus-visible/title:opacity-100" />
                </button>
            </h3>
            <AnimatedList appearOnMount={false} className={TILES}>
                {apps.slice(0, SECTION_PREVIEW).map(app => (
                    <AnimatedListItem key={app.slug}>
                        <CatalogTile app={app} {...props} />
                    </AnimatedListItem>
                ))}
                <AnimatedListItem key="all">
                    <ExploreTile category={category} apps={apps} onClick={open} />
                </AnimatedListItem>
            </AnimatedList>
        </section>
    )
}

// A shelf row is long enough to loop without a hole, however few apps the category has, and holds no
// more logos than that, however many it has.
const SHELF_ROW = 18

// Two rows of logos: the apps in their order, then the same ones from the middle on, so the rows
// never show the same logo side by side. An app without a logo has nothing to show there.
function shelfRows(all: VaultCatalogApp[]): VaultCatalogApp[][] {
    const apps = withLogo(all)
    if (apps.length === 0) return []
    const fill = (list: VaultCatalogApp[]) => Array.from({ length: SHELF_ROW }, (_, at) => list[at % list.length])
    const half = Math.ceil(apps.length / 2)
    return [fill(apps), fill([...apps.slice(half), ...apps.slice(0, half)])]
}

type CategoryProps = Omit<AppsProps, 'accountsOf'> & { category: ServiceCategory; apps: VaultCatalogApp[]; connected: VaultListItem[]; empty?: ReactNode }

// Every app of one category, the page its section opens: its line and its logos on the category's
// grain, each logo opening its app, then the tiles.
export function VaultCategoryApps({ category, apps, connected, empty, ...props }: CategoryProps) {
    const t = useTranslations('vault')
    const accountsOf = useMemo(() => groupByApp(connected), [connected])
    const scrollRef = useRef<HTMLDivElement | null>(null)
    // A member who cannot add an app only opens, from a logo, the apps the Vault already holds.
    const open = (app: VaultCatalogApp) => {
        const account = accountsOf.get(app.slug)?.[0]
        if (account) account.onOpen()
        else if (!props.addReason) props.onConnect(app)
    }

    return (
        <div className="@container flex min-h-0 flex-1 flex-col">
            <ScrollFade scrollRef={scrollRef} className="min-h-0 flex-1">
                <div className="p-4 pb-0">
                    <div className="relative isolate flex flex-col items-center gap-5 overflow-hidden rounded-2xl px-4 py-6 text-center text-white @lg:px-8 @lg:py-8">
                        <ShaderBand colors={categoryColors(category)} fade={false} className="-z-10" />
                        <motion.div {...MOTION.rise} className="flex flex-col gap-1">
                            <h3 className="text-2xl font-semibold tracking-tight text-balance">{t(`apps.categoryHeads.${category}.title`)}</h3>
                            <p className="text-sm text-white/80">{t(`apps.categoryHeads.${category}.line`)}</p>
                        </motion.div>
                        <motion.div {...MOTION.fade} className="-mx-4 flex w-[calc(100%+2rem)] flex-col gap-3 @lg:-mx-8 @lg:w-[calc(100%+4rem)]">
                            {shelfRows(apps).map((row, at) => (
                                <Marquee key={at} reverse={at % 2 === 1} speed={at % 2 === 1 ? 'slow' : 'base'} className="py-1.5">
                                    {row.map((app, index) => (
                                        <button key={`${app.slug}-${index}`} type="button" title={app.name} aria-label={app.name} onClick={() => open(app)} className={cn('relative block shrink-0 rounded-full hover:-translate-y-1', TILE_MOVE)}>
                                            <AppCoin app={app} size={48} className="shadow-lg" />
                                            {accountsOf.has(app.slug) && <StatusDot tone="success" className="absolute -end-0.5 -top-0.5" />}
                                        </button>
                                    ))}
                                </Marquee>
                            ))}
                        </motion.div>
                    </div>
                </div>
                <div className="p-4">{apps.length > 0 ? <Tiles apps={apps} accountsOf={accountsOf} scrollRef={scrollRef} appear {...props} /> : empty}</div>
            </ScrollFade>
        </div>
    )
}

// What the search found, a page of tiles at a time.
export function VaultSearchApps({ apps, connected, empty, ...props }: Omit<AppsProps, 'accountsOf'> & { apps: VaultCatalogApp[]; connected: VaultListItem[]; empty: ReactNode }) {
    const accountsOf = useMemo(() => groupByApp(connected), [connected])
    const scrollRef = useRef<HTMLDivElement | null>(null)
    return (
        <ScrollFade scrollRef={scrollRef} className="@container min-h-0 flex-1 p-4">
            {apps.length > 0 ? <Tiles apps={apps} accountsOf={accountsOf} scrollRef={scrollRef} appear {...props} /> : empty}
        </ScrollFade>
    )
}

// `appear`: a page just opened, its tiles come in one after the other. With `scrollRef`, the tiles
// come a page at a time as the list scrolls.
function Tiles({ apps, appear = false, scrollRef, ...props }: AppsProps & { apps: VaultCatalogApp[]; appear?: boolean; scrollRef?: RefObject<HTMLDivElement | null> }) {
    const [limit, setLimit] = useState(TILES_PAGE)
    // Other apps (the search typed further) start again at their first page, without remounting the
    // tiles. Compared by slugs: the panel hands a new array on every render.
    const listed = apps.map(app => app.slug).join(' ')
    const [shownList, setShownList] = useState(listed)
    if (shownList !== listed) {
        setShownList(listed)
        setLimit(TILES_PAGE)
    }
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    const loadMore = useCallback(() => setLimit(drawn => drawn + TILES_PAGE), [])
    useLoadMoreOnScroll({ sentinelRef, rootRef: scrollRef, enabled: !!scrollRef && limit < apps.length, loaded: limit, loadMore })
    return (
        <>
            <AnimatedList appearOnMount={appear} className={TILES}>
                {apps.slice(0, scrollRef ? limit : undefined).map(app => (
                    <AnimatedListItem key={app.slug}>
                        <CatalogTile app={app} {...props} />
                    </AnimatedListItem>
                ))}
            </AnimatedList>
            {scrollRef && <div ref={sentinelRef} className="h-px" />}
        </>
    )
}

function CatalogTile({ app, accountsOf, onConnect, addReason }: AppsProps & { app: VaultCatalogApp }) {
    const credits = useWorkspaceFeature('credits')
    const accounts = accountsOf.get(app.slug) ?? []
    return (
        <div className={cn(TILE, 'flex h-full min-w-0 items-center gap-3 p-3')}>
            <Icon {...serviceIconProps(app.icon, app.category)} size="md" />
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                    <span className="min-w-0 truncate">
                        <CatalogAppTitle name={app.name} thirdParty={app.thirdParty} premium={isPremiumApp(app)} onRequest={app.needsTeamActivation && accounts.length === 0} />
                    </span>
                    {accounts.length > 0 && <StatusDot tone="success" />}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                    {app.usagePrice && credits && (
                        <>
                            <UsagePriceLabel price={app.usagePrice} />
                            {' · '}
                        </>
                    )}
                    {app.summary}
                </span>
            </div>
            <ConnectButton app={app} accounts={accounts} onConnect={onConnect} addReason={addReason} />
        </div>
    )
}

// The colours of each category's grain: its explore tile, the head of its page and the head of its apps.
const CATEGORY_COLORS: Record<string, string[]> = {
    payments: ['#16123a', '#635bff', '#a960ee', '#3d2fb8'],
    ecommerce: ['#0d2416', '#2f9e5b', '#95d5a5', '#1f6e3e'],
    crm: ['#2a0f08', '#ff7a59', '#ffc1a8', '#b3462c'],
    marketing: ['#2b0a22', '#e1306c', '#ffb0cb', '#8f1d48'],
    seo: ['#0b1d2b', '#1f8ad6', '#9fd2f5', '#155c90'],
    analytics: ['#1d1407', '#f5a623', '#ffe0a3', '#a86b0c'],
    dev: ['#0e0e12', '#5e6ad2', '#b6bbf0', '#2c2f63'],
}

export const categoryColors = (category: string): string[] => CATEGORY_COLORS[category] ?? BRAND_BAND_COLORS

const TILE_MOVE = 'transition-transform ease-standard duration-(--motion-fast)'

// The last tile of a category, unlike the apps above it: the category's colours moving behind the
// logos it does not show yet.
function ExploreTile({ category, apps, onClick }: { category: ServiceCategory; apps: VaultCatalogApp[]; onClick: () => void }) {
    const t = useTranslations('vault')
    const hidden = apps.slice(SECTION_PREVIEW)
    const others = withLogo(hidden.length > 0 ? hidden : apps)
    return (
        <button type="button" onClick={onClick} className="group relative isolate flex h-full min-h-16 w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl p-3 text-start text-white">
            <ShaderBand colors={categoryColors(category)} fade={false} className="-z-10" />
            <span className="flex -space-x-2">
                {others.slice(0, 3).map(app => (
                    <AppCoin key={app.slug} app={app} size={30} className="shadow-md" />
                ))}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{hidden.length > 0 ? t('apps.moreApps', { count: hidden.length }) : t('apps.seeAll')}</span>
            <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-black/25 backdrop-blur-md group-hover:translate-x-0.5', TILE_MOVE)}>
                <ArrowRightIcon className="size-4" />
            </span>
        </button>
    )
}

function ConnectButton({ app, accounts, onConnect, addReason }: { app: VaultCatalogApp; accounts: VaultListItem[]; onConnect: (app: VaultCatalogApp) => void; addReason?: string }) {
    const t = useTranslations('vault')
    if (accounts.length > 0)
        return (
            <Button size="sm" variant="ghost" className="shrink-0 text-muted-foreground" onClick={accounts[0].onOpen}>
                {t('apps.manage')}
            </Button>
        )
    return (
        <TooltipDisabledReason reason={addReason} className="shrink-0">
            <Button size="sm" variant="outline" className="shrink-0" disabled={!!addReason} onClick={() => onConnect(app)}>
                <PlusIcon />
                {t('apps.connect')}
            </Button>
        </TooltipDisabledReason>
    )
}

// One card per account the workspace holds: its app, which account, who uses it.
export function ConnectedGrid({ items, className }: { items: VaultListItem[]; className?: string }) {
    const sorted = [...items].sort((a, b) => Number(b.attention) - Number(a.attention) || a.app.localeCompare(b.app))
    return (
        <AnimatedList appearOnMount={false} className={cn('grid grid-cols-1 gap-2 @md:grid-cols-2 @3xl:grid-cols-3', className)}>
            {sorted.map(item => (
                <AnimatedListItem key={item.key}>
                    <ConnectedCard item={item} />
                </AnimatedListItem>
            ))}
        </AnimatedList>
    )
}

function ConnectedCard({ item }: { item: VaultListItem }) {
    const t = useTranslations('vault')
    return (
        <button type="button" onClick={item.onOpen} className={cn(TILE, TILE_HOVER, 'flex h-full w-full min-w-0 flex-col gap-3 p-3 text-start')}>
            <span className="flex w-full min-w-0 items-center gap-3 @md:items-start">
                {item.icon('md')}
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">{item.app}</span>
                    <span className="truncate text-xs text-muted-foreground">{item.account ?? item.kindLabel ?? t('list.unnamed')}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 @md:hidden">
                    {item.attention && item.status}
                    <VaultCoworkerFaces usage={item.usage} size={22} />
                </span>
            </span>
            <span className="mt-auto flex w-full items-center justify-between gap-2 @max-md:hidden">
                {item.attention ? item.status : <span />}
                <VaultCoworkerFaces usage={item.usage} size={22} />
            </span>
        </button>
    )
}

export function NoMatch({ query }: { query: string }) {
    const t = useTranslations('vault')
    return (
        <AnimatePresence>
            <motion.p {...MOTION.fade} className="py-10 text-center text-sm text-muted-foreground">
                {t('apps.noMatch', { query: query.trim() })}
            </motion.p>
        </AnimatePresence>
    )
}

// Laid out like what loads: a title and the tiles under it.
function TilesSkeleton() {
    return (
        <div className="flex flex-col gap-2.5">
            <Skeleton className="h-3.5 w-20" />
            <div className={TILES}>
                {Array.from({ length: 6 }, (_, at) => (
                    <Skeleton key={at} className="h-16 rounded-xl" />
                ))}
            </div>
        </div>
    )
}

export function catalogAppMatches(app: VaultCatalogApp, query: string) {
    const needle = query.trim().toLowerCase()
    return !needle || app.name.toLowerCase().includes(needle) || app.summary.toLowerCase().includes(needle)
}

function groupByApp(items: VaultListItem[]) {
    const byApp = new Map<string, VaultListItem[]>()
    for (const item of items) if (item.group === 'apps') byApp.set(item.appKey, [...(byApp.get(item.appKey) ?? []), item])
    return byApp
}

// An icon that is not an image names a glyph of the app, which a coin does not draw.
const withLogo = (apps: VaultCatalogApp[]) => apps.filter(app => isBrandIconSrc(app.icon))

function featuredApps(apps: VaultCatalogApp[]): VaultCatalogApp[] {
    return apps.filter(app => app.featuredRank != null).sort((a, b) => (a.featuredRank ?? 0) - (b.featuredRank ?? 0))
}

function groupByCategory(apps: VaultCatalogApp[]): Array<[ServiceCategory, VaultCatalogApp[]]> {
    return SERVICE_CATEGORIES.flatMap(category => {
        const members = apps.filter(app => app.category === category)
        return members.length > 0 ? [[category, members] as [ServiceCategory, VaultCatalogApp[]]] : []
    })
}
