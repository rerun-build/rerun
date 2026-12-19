'use client'

import { ModelPickerList } from '@/components/agent/ModelSelector'
import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { isModelEnabled, isUsable, modelName, type RerunCredit } from '@/lib/engine/ai-sources'
import { connectionGroups, type ConnectionGroup } from '@/lib/engine/model-groups'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { BoxConnection, BoxDefault } from '@/lib/engine/types'
import { ChevronDownIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'
import { cn } from '@/lib/utils'
import { effortFor, REASONING_EFFORT_KEY, reasoningEffortsOf, type ModelRoute, type Provider, type ReasoningEffort } from '@rerun/contracts'
import { useDialogPortalContainer } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'

export type RoutesProps = {
    routes: ModelRoute[]
    connections: BoxConnection[]
    current: BoxDefault
    credit: RerunCredit
    onChange: (next: ModelRoute[]) => void
    readOnlyReason?: string
}

// `takenNames`: the names of the other routes, which this one may not take.
export type RouteItemProps = { route: ModelRoute; takenNames: string[]; onChange: (route: ModelRoute) => void; onRemove: () => void } & Omit<RoutesProps, 'routes' | 'onChange'>

// The tree edits one route at a time and hands back the whole list.
export function routeItems({ routes, onChange, ...rest }: RoutesProps): RouteItemProps[] {
    return routes.map(route => ({
        ...rest,
        route,
        takenNames: routes.filter(other => other.id !== route.id).map(other => other.name),
        onChange: next => onChange(routes.map(other => (other.id === next.id ? next : other))),
        onRemove: () => onChange(routes.filter(other => other.id !== route.id)),
    }))
}

export type ResolvedRouteModel = { provider: Provider; label: string; followsDefault: boolean; ready: boolean; sourceName: string }

export function useRouteModel(route: ModelRoute, connections: BoxConnection[], current: BoxDefault, credit: RerunCredit): ResolvedRouteModel {
    const { name: brandName } = useBrand()
    const pick = route.pick ?? current
    const source = connections.find(c => c.id === pick.connectionId)
    return {
        provider: source?.provider ?? 'rerun',
        label: modelName(pick.connectionId, pick.model, brandName, connections),
        followsDefault: route.pick === null,
        ready: !!source && isUsable(source, credit) && isModelEnabled(source, pick.model),
        sourceName: source?.name ?? pick.connectionId,
    }
}

// What a route runs on, in a few words: "Haiku 5.5 · High", or the default model it follows.
export function useRouteSummary(route: ModelRoute, model: ResolvedRouteModel, current: BoxDefault) {
    const t = useTranslations('connections.panel.routes')
    const tPicker = useTranslations('agent.modelSelector')
    const name = model.followsDefault ? t('followsDefault', { model: model.label }) : model.label
    const effort = route.effort && reasoningEffortsOf(model.provider, (route.pick ?? current).model).includes(route.effort) ? route.effort : null
    return effort ? tPicker('pillWithEffort', { model: name, effort: tPicker(REASONING_EFFORT_KEY[effort]) }) : name
}

// The chat's own model picker, reasoning included in each row's menu: one button instead of a model
// and an effort side by side. "Workspace default" makes the route follow the default model.
export function RouteModelPicker({ route, onChange, connections, current, credit, readOnlyReason, className }: Pick<RouteItemProps, 'route' | 'onChange' | 'connections' | 'current' | 'credit' | 'readOnlyReason'> & { className?: string }) {
    const tConnections = useTranslations('connections')
    const { name: brandName } = useBrand()
    const [open, setOpen] = useState(false)
    const [triggerRef, portalContainer] = useDialogPortalContainer<HTMLButtonElement>()
    const model = useRouteModel(route, connections, current, credit)
    const summary = useRouteSummary(route, model, current)
    const groups = useMemo(() => connectionGroups(connections, tConnections, brandName), [connections, tConnections, brandName])

    const isChecked = (group: ConnectionGroup, id: string) => route.pick?.connectionId === group.connectionId && route.pick.model === id
    const rowEffort = (group: ConnectionGroup, id: string): ReasoningEffort | null => (isChecked(group, id) ? effortFor(group.provider, id, route.effort) : null)
    const pick = (next: Pick<ModelRoute, 'pick' | 'effort'>) => {
        onChange({ ...route, ...next })
        setOpen(false)
    }

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <TooltipDisabledReason reason={readOnlyReason} className="flex w-full">
                <PopoverTrigger ref={triggerRef} asChild>
                    <Button variant="outline" size="sm" disabled={!!readOnlyReason} className={cn('w-full min-w-0 justify-start gap-2', !model.ready && 'border-warning/40 text-warning', className)}>
                        <ProviderIcon provider={model.provider} className="size-3.5 shrink-0" />
                        <span className="truncate">{summary}</span>
                        <ChevronDownIcon className="ms-auto size-3.5 shrink-0 opacity-60" />
                    </Button>
                </PopoverTrigger>
            </TooltipDisabledReason>
            <PopoverContent container={portalContainer} align="start" sideOffset={6} className="w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0">
                <ModelPickerList
                    groups={groups}
                    defaultRow={{ model: current.model, checked: route.pick === null }}
                    onPickDefault={() => pick({ pick: null, effort: route.effort })}
                    isChecked={isChecked}
                    rowEffort={rowEffort}
                    onPick={(group, id, effort) => pick({ pick: { connectionId: group.connectionId, model: id }, effort: effortFor(group.provider, id, effort) })}
                    onAddProvider={() => setOpen(false)}
                    onManage={() => setOpen(false)}
                    pinnable={false}
                />
            </PopoverContent>
        </Popover>
    )
}

export function RouteNotReady({ model }: { model: ResolvedRouteModel }) {
    const t = useTranslations('connections.panel.routes')
    if (model.ready) return null
    return <p className="text-xs text-warning">{t('notReady', { source: model.sourceName })}</p>
}

// The name as asked, or numbered when another route has it: the engine refuses two routes of one name.
export function uniqueRouteName(name: string, takenNames: string[]): string {
    const taken = new Set(takenNames.map(other => other.trim().toLowerCase()))
    if (!taken.has(name.trim().toLowerCase())) return name
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`
}

export function newRoute(fields: Partial<ModelRoute> = {}): ModelRoute {
    return { id: randomUuid(), name: '', description: '', pick: null, effort: null, template: null, examples: [], ...fields }
}
