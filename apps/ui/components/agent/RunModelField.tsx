'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { Field } from '@/components/ui/field'
import { ModelTierRow } from '@/components/agent/ModelTierRow'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { useAvailableModels, type ConnectionGroup } from '@/hooks/useAvailableModels'
import { modelName } from '@/lib/engine/ai-sources'
import { pickedModelLabel } from '@/lib/engine/model-groups'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { EngineProvider } from '@/lib/engine/types'
import { ZapIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { routableRoutes, type AutomationRoute } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useMemo, useState } from 'react'

// A model id alone no longer identifies a choice: two Claude subscriptions both serve `opus`. The
// Select carries the pair, and this is the only place that knows how it is spelled.
const SEPARATOR = '::'

// Radix reserves the empty string for "no value", so "follow the agent" needs a sentinel of its own
// rather than the empty encoding a null pair would otherwise produce.
const AGENT_DEFAULT = 'agent-default'
const SMART_ROUTING = 'smart-routing'

// `smartRoute`: on Smart routing, with the route the instruction got when it was last saved (none yet
// on a pick not saved). Its pair is then that route's, written by the hub.
export type RunModelPick = { connectionId: string | null; model: string | null; smartRoute?: AutomationRoute | null }

function encode(pick: RunModelPick): string {
    if (pick.smartRoute) return SMART_ROUTING
    return pick.model ? `${pick.connectionId ?? ''}${SEPARATOR}${pick.model}` : AGENT_DEFAULT
}

function decode(value: string): RunModelPick {
    if (value === SMART_ROUTING) return { connectionId: null, model: null, smartRoute: { name: null } }
    if (value === AGENT_DEFAULT) return { connectionId: null, model: null }
    const at = value.indexOf(SEPARATOR)
    if (at === -1) return { connectionId: null, model: value }
    return { connectionId: value.slice(0, at) || null, model: value.slice(at + SEPARATOR.length) }
}

// Model picker for a run that fires without a user: a schedule or a webhook trigger. A new routine
// starts on the agent's own model, which is itself the Box default when the agent picked nothing,
// so it follows the Box instead of freezing today's pair forever.
export function useRunModel(agentId: string) {
    const { availableGroups, resolvedModel } = useAvailableModels(agentId)
    const [pick, setPick] = useState<RunModelPick>({ connectionId: null, model: null })

    // The engine stores a provider next to the connection for its telemetry and its prompt caching.
    // An id no group knows is one the user typed in: served by OpenRouter, like every custom model.
    const providerFor = useCallback(
        (value: RunModelPick): EngineProvider | null => (value.model ? ((availableGroups.find(g => g.connectionId === value.connectionId)?.provider ?? 'openrouter') as EngineProvider) : null),
        [availableGroups]
    )

    // The workspace's routes decide whether Smart routing can be picked; a coworker's own list is read
    // when the routine is saved.
    const { routes } = useWorkspaceConnections()
    const smartRoutingAvailable = routes.enabled && routableRoutes(routes.routes).length > 0

    return { pick, setPick, availableGroups, providerFor, agentModel: resolvedModel, smartRoutingAvailable }
}

type RunModelFieldProps = {
    id: string
    value: RunModelPick
    onChange: (pick: RunModelPick) => void
    availableGroups: ConnectionGroup[]
    helperText: string
    // What the agent's own model resolves to today, so the default entry is not a blind choice.
    agentModel?: string | null
    disabled?: boolean
    // Offers Smart routing at the top, greyed with its reason while the workspace has no route.
    smartRoutingAvailable?: boolean
}

export function RunModelField({ id, value, onChange, availableGroups, helperText, agentModel, disabled, smartRoutingAvailable }: RunModelFieldProps) {
    const t = useTranslations('agent.runModelField')
    const { name: brandName } = useBrand()
    const modelPicker = useWorkspaceFeature('modelPicker')
    const { connections } = useWorkspaceConnections()
    // Keep a pair that is no longer available (connection deleted, model switched off) selectable,
    // so the routine stays editable instead of silently losing it.
    const orphan = useMemo(
        () => (value.model && !availableGroups.some(g => g.connectionId === value.connectionId && g.models.some(m => m.id === value.model)) ? { connectionId: value.connectionId, model: value.model } : null),
        [availableGroups, value]
    )

    const agentDefaultLabel = agentModel ? t('coworkerDefaultWithModel', { model: pickedModelLabel(availableGroups, null, agentModel, brandName) }) : t('coworkerDefault')
    // Spelled out rather than mirrored from the picked item: a tier's item is a two-line row.
    const pickedLabel = value.model ? modelName(value.connectionId ?? '', value.model, brandName, connections) : agentDefaultLabel
    const routedModel = value.model ? modelName(value.connectionId ?? '', value.model, brandName, connections) : pickedModelLabel(availableGroups, null, agentModel ?? '', brandName)
    const smartLabel = !value.smartRoute ? null : value.smartRoute.name ? t('smartRoutingRoute', { route: value.smartRoute.name, model: routedModel }) : value.model || agentModel ? t('smartRoutingOther', { model: routedModel }) : t('smartRouting')
    const triggerLabel = smartLabel ?? pickedLabel
    // A routine already on Smart routing stays so even once the workspace has no route left to give it.
    const smartOffered = smartRoutingAvailable !== undefined || !!value.smartRoute
    const smartDisabledReason = smartRoutingAvailable || value.smartRoute ? undefined : t('smartRoutingNoRoute')

    const pick = (encoded: string) => onChange(decode(encoded))

    if (!modelPicker) return null

    return (
        <Field label={t('label')} htmlFor={id} helperText={value.smartRoute && !value.smartRoute.name && !value.model ? t('smartRoutingHint') : helperText}>
            <Select value={encode(value)} onValueChange={pick} disabled={disabled}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue placeholder={t('placeholder')}>{triggerLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {smartOffered && (
                        <SelectGroup>
                            <TooltipDisabledReason reason={smartDisabledReason} side="right" className="flex w-full">
                                <SelectItem value={SMART_ROUTING} disabled={!!smartDisabledReason} className="flex-1">
                                    <span className="flex items-center gap-1.5">
                                        <ZapIcon className="size-3.5" />
                                        {t('smartRouting')}
                                    </span>
                                </SelectItem>
                            </TooltipDisabledReason>
                        </SelectGroup>
                    )}
                    <SelectGroup>
                        <SelectItem value={AGENT_DEFAULT}>{agentDefaultLabel}</SelectItem>
                    </SelectGroup>
                    {availableGroups.map(group => (
                        <SelectGroup key={group.connectionId}>
                            <SelectLabel className="flex items-center gap-1.5">
                                <ProviderIcon provider={group.provider} className="size-3.5" />
                                {group.label}
                            </SelectLabel>
                            {group.models.map(m => (
                                <TooltipDisabledReason key={m.id} reason={m.unavailable} side="right" className="flex w-full">
                                    <SelectItem
                                        value={encode({ connectionId: group.connectionId, model: m.id })}
                                        disabled={!!m.unavailable}
                                        className={cn('flex-1', m.description && '*:[span]:last:flex-1')}
                                    >
                                        {m.description ? <ModelTierRow label={m.label} description={m.description} power={m.power} /> : m.label}
                                    </SelectItem>
                                </TooltipDisabledReason>
                            ))}
                        </SelectGroup>
                    ))}
                    {orphan && (
                        <SelectGroup>
                            <SelectLabel>{t('current')}</SelectLabel>
                            <SelectItem value={encode(orphan)}>{modelName(orphan.connectionId ?? '', orphan.model, brandName, connections)}</SelectItem>
                        </SelectGroup>
                    )}
                </SelectContent>
            </Select>
        </Field>
    )
}
