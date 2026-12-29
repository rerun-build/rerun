'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { DefaultRow, Group, SourceRow } from '@/components/connections/AiProvidersPanel'
import { BackupsGroup } from '@/components/connections/BackupsGroup'
import { RoutesScopeGroup, type BoxRoutesScopeProps } from '@/components/connections/routes/RoutesScopeGroup'
import { NoPlanNotice } from '@/components/connections/NoPlanNotice'
import { AddSlot, PlanLimitMeter } from '@/components/connections/SourceBits'
import { PanelList, PanelScroller } from '@/components/ui/panel-list'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { livePlanWindows, planWindowName, providerPitch, sourceKind, sourceSummary, type AddableProvider, type RerunCredit } from '@/lib/engine/ai-sources'
import { catalogFor } from '@/lib/engine/models'
import { Icon } from '@/components/ui/icon'
import { ProviderIcon, providerGlyph } from '@/lib/engine/provider-icons'
import type { BoxBackupModels, BoxConnection, BoxDefault } from '@/lib/engine/types'
import type { AiSection } from '@/lib/settings/panels'
import { CreditCardIcon, KeyIcon, LayersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { RERUN_CONNECTION_ID, tightestPlanWindow, type ModelRoute } from '@rerun/contracts'
import { Glide } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { ComponentType, ReactNode } from 'react'

type AiSectionsProps = {
    connections: BoxConnection[]
    current: BoxDefault
    credit: RerunCredit
    backups: BoxBackupModels
    readOnlyReason?: string
    // The default model, the routes and the backups are choices of routing, held by a permission of their own.
    defaultReadOnlyReason?: string
    routingReadOnlyReason?: string
    // Absent for a workspace with no plan: nothing new can be added.
    onAdd?: (provider: AddableProvider) => void
    plans: AddableProvider[]
    keys: AddableProvider[]
    onOpen: (connectionId: string) => void
    onPickDefault: (pick: BoxDefault) => void
    onSaveBackups: (next: BoxBackupModels) => void
    // The kinds of task Smart routing tells apart. Absent, the section keeps the default model and the backups only.
    routes?: { list: ModelRoute[]; onSave: (next: ModelRoute[]) => void } & Pick<BoxRoutesScopeProps, 'enabled' | 'onEnabledChange' | 'onUseForAll' | 'boxes' | 'onBoxChange'>
}

type ListedSection = Exclude<AiSection, 'included'>

const SECTION_ICONS: Record<ListedSection, ComponentType<{ className?: string }>> = { models: LayersIcon, plans: CreditCardIcon, keys: KeyIcon }

// What the header on the right says for a section: it changes, animated, as the menu moves. The Rerun
// credit's section wears the header of its connection instead (AiProvidersPanel).
export function useSectionHeader(section: ListedSection) {
    const t = useTranslations('connections.panel.sections')
    return { icon: SECTION_ICONS[section], title: t(`${section}.label`), description: t(`${section}.description`) }
}

// The dialog's frame: the menu on the side (tabs on a phone), the page of the section on the right.
export function AiProvidersAside({ active, onSelect, connections, credit, children }: { active: AiSection; onSelect: (section: AiSection) => void; connections: BoxConnection[]; credit: RerunCredit; children: ReactNode }) {
    const tDialog = useTranslations('dialogs.aiProviders')
    const t = useTranslations('connections.panel.sections')
    const { name: brandName } = useBrand()
    const rerun = connections.find(c => c.id === RERUN_CONNECTION_ID)
    const rerunShown = !!rerun && !(credit.managed && credit.none)
    const count = (kind: 'plan' | 'key') => connections.filter(c => sourceKind(c.provider) === kind).length
    const items: { id: ListedSection; label: string; count?: number }[] = [
        { id: 'models', label: t('models.label') },
        { id: 'plans', label: t('plans.label'), count: count('plan') },
        { id: 'keys', label: t('keys.label'), count: count('key') },
    ]

    return (
        <div className="@container flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col @2xl:grid @2xl:grid-cols-[14rem_minmax(0,1fr)]">
                <nav className="relative hidden min-h-0 flex-col border-e bg-muted/30 @2xl:flex">
                    <Glide className="bg-accent/40" />
                    <p className="px-4 pt-5 pb-3 text-sm font-medium">{tDialog('title')}</p>
                    <div className="flex flex-1 flex-col gap-0.5 px-2">
                        {items.map(item => (
                            <NavItem key={item.id} icon={SECTION_ICONS[item.id]} label={item.label} count={item.count} selected={active === item.id} onSelect={() => onSelect(item.id)} />
                        ))}
                    </div>
                    {rerun && rerunShown && <CreditFooter rerun={rerun} credit={credit} selected={active === 'included'} onSelect={() => onSelect('included')} />}
                </nav>
                <Tabs value={active} onValueChange={value => onSelect(value as AiSection)} className="shrink-0 border-b @2xl:hidden">
                    <TabsList className="max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
                        {[...items, ...(rerunShown ? [{ id: 'included' as const, label: brandName }] : [])].map(item => (
                            <TabsTrigger key={item.id} value={item.id}>
                                {item.label}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
            </div>
        </div>
    )
}

function NavItem({ icon: ItemIcon, label, count, selected, onSelect }: { icon: ComponentType<{ className?: string }>; label: string; count?: number; selected: boolean; onSelect: () => void }) {
    return (
        <button
            type="button"
            data-glide-row={selected ? undefined : ''}
            aria-current={selected ? 'page' : undefined}
            onClick={onSelect}
            className={cn('relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-sm transition-colors', selected ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
            <ItemIcon className="size-4 shrink-0" />
            <span className="flex-1 truncate">{label}</span>
            {!!count && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
        </button>
    )
}

// The Rerun credit at the foot of the menu: what comes with the plan, out of the way.
function CreditFooter({ rerun, credit, selected, onSelect }: { rerun: BoxConnection; credit: RerunCredit; selected: boolean; onSelect: () => void }) {
    const t = useTranslations('connections')
    const locale = useLocale()
    const { name: brandName } = useBrand()
    return (
        <div className="border-t p-2">
            <button type="button" data-glide-row={selected ? undefined : ''} aria-current={selected ? 'page' : undefined} onClick={onSelect} className={cn('relative flex w-full items-center gap-2.5 rounded-md p-2 text-start transition-colors', selected && 'bg-accent')}>
                <ProviderIcon provider="rerun" className="size-5 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-xs font-medium">{brandName}</span>
                    {credit.none ? (
                        <span className="truncate text-[11px] text-muted-foreground">{sourceSummary(rerun, credit, t, locale)}</span>
                    ) : (
                        <Progress value={credit.percent} size="sm" tone={credit.percent >= 100 ? 'destructive' : 'brand'} label={t('meter.monthlyCredits')} />
                    )}
                </span>
                {!credit.none && <span className="text-[11px] tabular-nums text-muted-foreground">{credit.percent}%</span>}
            </button>
        </div>
    )
}

// The Rerun credit's section is its own page (ConnectionDetail), opened by the panel: not here.
export function AiSectionBody({ section, ...props }: AiSectionsProps & { section: ListedSection }) {
    const { onAdd } = props
    return (
        <PanelScroller className="space-y-6 p-4">
            {section === 'models' && <ModelsBlock {...props} />}
            {(section === 'plans' || section === 'keys') && <SourcesBlock {...props} only={section === 'plans' ? 'plan' : 'key'} />}
            {!onAdd && (section === 'plans' || section === 'keys') && <NoPlanNotice />}
        </PanelScroller>
    )
}

// The default model, the routes Smart routing picks from and the chain behind them: all answer "which model runs".
function ModelsBlock({ connections, current, credit, backups, routes, routingReadOnlyReason, defaultReadOnlyReason, onOpen, onPickDefault, onSaveBackups }: AiSectionsProps) {
    const t = useTranslations('connections')
    return (
        <>
            <Group title={t('panel.groups.default')}>
                <DefaultRow connections={connections} current={current} credit={credit} onPick={onPickDefault} onFix={onOpen} readOnlyReason={defaultReadOnlyReason} />
            </Group>
            {routes && <RoutesScopeGroup enabled={routes.enabled} onEnabledChange={routes.onEnabledChange} onUseForAll={routes.onUseForAll} boxes={routes.boxes} onBoxChange={routes.onBoxChange} routes={routes.list} connections={connections} current={current} credit={credit} onChange={routes.onSave} readOnlyReason={routingReadOnlyReason} />}
            <BackupsGroup connections={connections} backups={backups} current={current} credit={credit} onChange={onSaveBackups} readOnlyReason={routingReadOnlyReason} />
        </>
    )
}

function SourcesBlock({ only, connections, credit, onAdd, plans, keys, onOpen, readOnlyReason }: AiSectionsProps & { only: 'plan' | 'key' }) {
    const t = useTranslations('connections')
    const sources = connections.filter(c => sourceKind(c.provider) === only)
    return (
        <div className="space-y-2">
            {sources.length > 0 && (
                <PanelList>
                    {sources.map(source => {
                        const tightest = source.connected ? tightestPlanWindow(livePlanWindows(source)) : null
                        return (
                            <SourceRow key={source.id} source={source} credit={credit} onClick={() => onOpen(source.id)}>
                                {tightest && <PlanLimitMeter percent={tightest.usedPercent} label={t('meter.planLimit', { name: planWindowName(tightest, t, source.provider) })} className="mt-1.5 max-w-56" />}
                            </SourceRow>
                        )
                    })}
                </PanelList>
            )}
            {onAdd && <AddTiles only={only} providers={only === 'plan' ? plans : keys} onAdd={onAdd} readOnlyReason={readOnlyReason} />}
        </div>
    )
}

type AddTilesProps = { only: 'plan' | 'key'; providers: AddableProvider[]; onAdd: (provider: AddableProvider) => void; readOnlyReason?: string }

// One dashed tile per provider, after the ones already plugged in: the empty slots the next one goes into.
function AddTiles({ only, providers, onAdd, readOnlyReason }: AddTilesProps) {
    const t = useTranslations('connections')
    return (
        <div className="@container space-y-2 pt-2">
            <p className="text-xs font-medium text-muted-foreground">{only === 'plan' ? t('panel.addSubscription') : t('panel.addApiKey')}</p>
            <div className="grid gap-2 @sm:grid-cols-2">
                {providers.map(provider => (
                    <TooltipDisabledReason key={provider} reason={readOnlyReason} className="flex w-full min-w-0">
                        <AddSlot disabled={!!readOnlyReason} onClick={() => onAdd(provider)} className="min-w-0 overflow-hidden">
                            <Icon size="md" icon={providerGlyph(provider)} className="transition-transform duration-300 group-hover:-translate-y-0.5" />
                            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <span className="truncate text-sm font-medium">{providerPitch(provider, t).title}</span>
                                <ModelChips provider={provider} fallback={providerPitch(provider, t).hint} />
                            </span>
                        </AddSlot>
                    </TooltipDisabledReason>
                ))}
            </div>
        </div>
    )
}

const CHIPS_PER_PROVIDER = 6

// The strongest models a provider serves, as chips that roll by while the tile is hovered.
function ModelChips({ provider, fallback }: { provider: AddableProvider; fallback: string }) {
    const { name: brandName } = useBrand()
    const labels = [...new Set([...catalogFor(provider, brandName).models].sort((a, b) => (b.power ?? 0) - (a.power ?? 0)).map(model => model.label))].slice(0, CHIPS_PER_PROVIDER)
    if (labels.length === 0) return <span className="h-5 w-full truncate text-xs text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100">{fallback}</span>

    // The same row twice: the sharp one fades out toward the edges onto a blurred copy underneath, so
    // the chips go soft as they leave instead of being cut (the landing's testimonials do the same).
    const row = (blurred: boolean) => (
        <ul aria-hidden={blurred || undefined} className={cn('animate-roll flex w-max flex-nowrap gap-1.5 py-1 pe-1.5 [animation-play-state:paused] group-hover:[animation-play-state:running] motion-reduce:animate-none', blurred && 'blur-[3px]')}>
            {[...labels, ...labels].map((label, index) => (
                <li key={index} aria-hidden={index >= labels.length || undefined} className="shrink-0 rounded-full border bg-background px-2 py-0.5 text-[11px] whitespace-nowrap text-muted-foreground">
                    {label}
                </li>
            ))}
        </ul>
    )
    return (
        <div dir="ltr" className="relative w-full overflow-hidden opacity-50 transition-opacity group-hover:opacity-100">
            <div className="absolute inset-0 mask-[linear-gradient(to_right,black,transparent_22%,transparent_78%,black)]">{row(true)}</div>
            <div className="relative mask-[linear-gradient(to_right,transparent,black_22%,black_78%,transparent)]">{row(false)}</div>
        </div>
    )
}
