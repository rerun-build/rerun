'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { AddSlot } from '@/components/connections/SourceBits'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Icon } from '@/components/ui/icon'
import { PANEL_CARD, PanelRow } from '@/components/ui/panel-row'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { modelName } from '@/lib/engine/ai-sources'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { ChevronRightIcon, PencilIcon, PlusIcon, ZapIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { TreeBranch } from '@rerun/ui/primitives'
import { useDialogPortalContainer } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import type { BoxDefault } from '@/lib/engine/types'
import type { ModelRoute } from '@rerun/contracts'
import { ROUTE_TEMPLATES, weightedPick, type RouteTemplateKey, type RouteWeight } from './model-routes'
import { RouteEditor } from './RouteEditor'
import { newRoute, routeItems, uniqueRouteName, useRouteModel, useRouteSummary, type RouteItemProps, type RoutesProps } from './RouteFields'
import { DefaultRouteLabel } from './RoutesShared'

type RoutesTreeProps = RoutesProps & {
    openId: string | null
    onOpen: (id: string | null) => void
    addDisabledReason?: string
    // Something to show at the end of the Smart routing row (its switch), and whether the branches are hidden.
    autoTrailing?: ReactNode
    collapsed?: boolean
}

// Smart routing on top, one branch per route with the model it runs on, a click edits it in a popover, a branch
// to add one from a template, and a dashed last branch for anything else.
export function RoutesTree({ openId, onOpen, addDisabledReason, autoTrailing, collapsed = false, ...props }: RoutesTreeProps) {
    const t = useTranslations('connections.panel.routes')
    const add = (route: ModelRoute) => {
        props.onChange([...props.routes, route])
        onOpen(route.id)
    }
    return (
        <div className="@container flex flex-col">
            <AutoNode trailing={autoTrailing} muted={collapsed} />
            {!collapsed && (
            <ul className="ms-4">
                {routeItems(props).map(item => (
                    <Branch key={item.route.id}>
                        <TreeRoute {...item} open={openId === item.route.id} onOpenChange={open => onOpen(open ? item.route.id : null)} />
                    </Branch>
                ))}
                <Branch>
                    <AddRouteMenu routes={props.routes} connections={props.connections} current={props.current} disabledReason={addDisabledReason} onAdd={add} />
                </Branch>
                <Branch last>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
                        <span className="italic">{t('otherwise')}</span>
                        <DefaultRouteLabel current={props.current} connections={props.connections} />
                    </div>
                </Branch>
            </ul>
            )}
        </div>
    )
}

function AutoNode({ trailing, muted = false }: { trailing?: ReactNode; muted?: boolean }) {
    const t = useTranslations('connections.panel.routes')
    return (
        <div className={cn('flex items-center gap-3 px-4 py-3', PANEL_CARD)}>
            <Icon size="md" icon={ZapIcon} className={cn('transition-opacity duration-(--motion-fast) ease-standard', muted && 'opacity-35')} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">{t('auto')}</span>
                <span className="truncate text-xs text-muted-foreground">{t('autoLead')}</span>
            </span>
            {trailing}
        </div>
    )
}

function Branch({ last = false, children }: { last?: boolean; children: ReactNode }) {
    return (
        <TreeBranch as="li" last={last} className="ps-4 pt-2">
            {children}
        </TreeBranch>
    )
}

function TreeRoute({ route, open, onOpenChange, ...item }: RouteItemProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    const model = useRouteModel(route, item.connections, item.current, item.credit)
    const summary = useRouteSummary(route, model, item.current)
    const [anchorRef, portalContainer] = useDialogPortalContainer<HTMLDivElement>()
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverAnchor asChild>
                <div ref={anchorRef}>
                    <PanelRow
                        onClick={() => onOpenChange(!open)}
                        className={cn(open && 'from-accent/70')}
                        title={route.name}
                        actions={
                            <>
                                <span className={cn('flex max-w-48 items-center gap-1.5 text-xs', model.ready ? 'text-muted-foreground' : 'text-warning')}>
                                    <ProviderIcon provider={model.provider} className="size-3.5 shrink-0" />
                                    <span className="truncate">{summary}</span>
                                </span>
                                <ChevronRightIcon className="ms-1 size-4 text-muted-foreground" />
                            </>
                        }
                    />
                </div>
            </PopoverAnchor>
            <PopoverContent container={portalContainer} align="end" side="bottom" className="w-[22rem] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0">
                <RouteEditor route={route} {...item} onDone={() => onOpenChange(false)} />
            </PopoverContent>
        </Popover>
    )
}

type AddRouteMenuProps = Pick<RoutesProps, 'routes' | 'connections' | 'current'> & { disabledReason?: string; onAdd: (route: ModelRoute) => void }

const WEIGHTS: RouteWeight[] = ['light', 'strong']

// "Add route" opens the kinds of task already written, grouped by the model they move to, so nobody
// starts from an empty box; a custom route stays at the bottom.
function AddRouteMenu({ routes, connections, current, disabledReason, onAdd }: AddRouteMenuProps) {
    const t = useTranslations('connections.panel.routes')
    const { name: brandName } = useBrand()
    const [open, setOpen] = useState(false)
    const [triggerRef, portalContainer] = useDialogPortalContainer<HTMLButtonElement>()
    const used = new Set(routes.map(route => route.template))
    const custom = useCustomRoute(routes)
    const picks = { light: weightedPick(connections, current, 'light'), strong: weightedPick(connections, current, 'strong') }
    const provider = connections.find(c => c.id === current.connectionId)?.provider
    const heading = (weight: RouteWeight, pick: BoxDefault) => t(weight === 'light' ? 'groupLight' : 'groupStrong', { model: modelName(pick.connectionId, pick.model, brandName, connections) })
    const fromTemplate = (key: RouteTemplateKey, weight: RouteWeight) =>
        newRoute({ name: uniqueRouteName(t(`templates.${key}.name`), routes.map(route => route.name)), description: t(`templates.${key}.description`), examples: [t(`templates.${key}.example1`), t(`templates.${key}.example2`)], template: key, pick: picks[weight] })
    const slot = (
        <AddSlot disabled={!!disabledReason} className="rounded-md px-3 py-2 disabled:hover:bg-transparent">
            <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-sm font-medium">{t('add')}</span>
        </AddSlot>
    )
    if (disabledReason) {
        return (
            <TooltipDisabledReason reason={disabledReason} className="flex w-full">
                {slot}
            </TooltipDisabledReason>
        )
    }
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger ref={triggerRef} asChild>
                {slot}
            </PopoverTrigger>
            <PopoverContent container={portalContainer} align="start" sideOffset={6} className="flex max-h-[min(28rem,70vh)] w-96 max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0">
                <Command className="min-h-0 flex-1">
                    <CommandList className="max-h-none flex-1 overflow-y-auto">
                        {WEIGHTS.map(weight => {
                            // On the default model a route would do what "Anything else" does: no group then.
                            const templates = ROUTE_TEMPLATES.filter(template => template.weight === weight && !used.has(template.key))
                            const pick = picks[weight]
                            if (!pick || templates.length === 0) return null
                            return (
                                <CommandGroup
                                    key={weight}
                                    heading={
                                        <span className="flex items-center gap-1.5">
                                            <ProviderIcon provider={provider} className="size-3" />
                                            {heading(weight, pick)}
                                        </span>
                                    }
                                >
                                    {templates.map(template => (
                                        <CommandItem
                                            key={template.key}
                                            value={template.key}
                                            onSelect={() => {
                                                setOpen(false)
                                                onAdd(fromTemplate(template.key, weight))
                                            }}
                                            className="flex-col items-start gap-0.5 py-1.5 [--command-check:none]"
                                        >
                                            <span className="text-sm leading-tight">{t(`templates.${template.key}.name`)}</span>
                                            <span className="text-xs leading-snug text-muted-foreground">{t(`templates.${template.key}.description`)}</span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            )
                        })}
                    </CommandList>
                </Command>
                <button
                    type="button"
                    onClick={() => {
                        setOpen(false)
                        onAdd(custom())
                    }}
                    className="flex shrink-0 items-center gap-2 border-t px-3 py-2 text-start transition-colors hover:bg-accent/40"
                >
                    <PencilIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-col">
                        <span className="text-sm leading-tight">{t('custom.name')}</span>
                        <span className="text-xs leading-snug text-muted-foreground">{t('custom.description')}</span>
                    </span>
                </button>
            </PopoverContent>
        </Popover>
    )
}

// Named "Custom route", then "Custom route 2"…: two routes never share a name, the engine refuses it.
function useCustomRoute(routes: ModelRoute[]) {
    const t = useTranslations('connections.panel.routes')
    return () => newRoute({ name: uniqueRouteName(t('custom.name'), routes.map(route => route.name)) })
}

