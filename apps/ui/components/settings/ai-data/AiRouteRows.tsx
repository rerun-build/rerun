'use client'

import { AI_HELPERS, AI_REGIONS, helpersRunIn, type AiRegion, type OffRegionCoworker } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { Appear } from '@rerun/ui/motion'
import { PanelRadioGroup, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { GlobeIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AI_HELPER_ICON, SavedMark, useLock, type AiDataProps } from './ai-data-parts'
import { RegionFlag } from './region-flags'

// The route the Rerun credit takes: three rows, one picked. A route that changes something (features it
// cuts, coworkers it leaves without their model) first says exactly what, and asks.
export function AiRouteRows({ value, onChange, disabledReason, managedBy, offRegion = {}, savedAt }: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    const lock = useLock({ disabledReason, managedBy })
    const [pending, setPending] = useState<AiRegion | null>(null)
    const credits = useWorkspaceFeature('credits')
    const title = t(credits ? 'route.title' : 'route.titleNoCredits')
    const stopped = (region: AiRegion) => (region === 'global' ? [] : (offRegion[region] ?? []))

    const pick = (region: AiRegion) => {
        if (region === value.region) return setPending(null)
        if (helpersRunIn(region) && stopped(region).length === 0) {
            setPending(null)
            return onChange({ ...value, region })
        }
        setPending(region)
    }

    return (
        <PanelSection label={title} description={t(credits ? 'route.hint' : 'route.hintNoCredits')} aside={<SavedMark at={savedAt} />}>
            <TooltipDisabledReason reason={lock} className="flex w-full">
                <PanelRadioGroup label={title}>
                    {AI_REGIONS.map(region => (
                        <PanelRow key={region} leading={<RouteMark region={region} />} title={t(`route.options.${region}.title`)} description={t(`route.options.${region}.summary`)} disabled={!!lock} onClick={() => pick(region)} className={cn(pending === region && 'bg-accent/60')} checked={value.region === region} />
                    ))}
                </PanelRadioGroup>
            </TooltipDisabledReason>
            <Appear preset="collapse" show={pending !== null} initial={false}>
                {pending && pending !== 'global' && (
                    <RouteConfirm
                        region={pending}
                        stopped={stopped(pending)}
                        onCancel={() => setPending(null)}
                        onConfirm={() => {
                            onChange({ ...value, region: pending })
                            setPending(null)
                        }}
                    />
                )}
            </Appear>
            <StoppedAlert region={value.region} stopped={stopped(value.region)} />
        </PanelSection>
    )
}

function RouteConfirm({ region, stopped, onCancel, onConfirm }: { region: Exclude<AiRegion, 'global'>; stopped: OffRegionCoworker[]; onCancel: () => void; onConfirm: () => void }) {
    const t = useTranslations('workspace.aiData.route.confirm')
    const tHelpers = useTranslations('workspace.aiData.helpers.uses')
    const tCommon = useTranslations('common')
    return (
        <div role="group" aria-label={t('title', { region })} className="flex flex-col gap-4 rounded-xl bg-warning/5 p-4 ring-1 ring-warning/30 ring-inset">
            <span className="text-sm font-medium text-pretty">{t('title', { region })}</span>
            {!helpersRunIn(region) && (
                <div className="flex flex-col gap-2">
                    <span className="text-xs text-pretty text-muted-foreground">{t('helpersOff')}</span>
                    <span className="flex flex-wrap gap-1.5">
                        {AI_HELPERS.map(helper => {
                            const HelperIcon = AI_HELPER_ICON[helper]
                            return (
                                <span key={helper} className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-muted px-2 text-xs">
                                    <HelperIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                    {tHelpers(`${helper}.label`)}
                                </span>
                            )
                        })}
                    </span>
                </div>
            )}
            {stopped.length > 0 && (
                <div className="flex flex-col gap-2">
                    <span className="text-xs text-pretty text-muted-foreground">{t('coworkersStop', { count: stopped.length })}</span>
                    <span className="flex flex-wrap gap-1.5">
                        {stopped.map(coworker => (
                            <span key={coworker.agentId} className="inline-flex h-8 max-w-full items-center gap-2 rounded-lg bg-muted ps-1 pe-2 text-xs">
                                <CoworkerFace agentId={coworker.agentId} size={22} />
                                <span className="truncate font-medium">{coworker.name}</span>
                                <span className="shrink-0 text-muted-foreground">{coworker.model}</span>
                            </span>
                        ))}
                    </span>
                </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={onCancel}>
                    {tCommon('cancel')}
                </Button>
                <Button type="button" size="sm" onClick={onConfirm}>
                    {t('cta', { region })}
                </Button>
            </div>
        </div>
    )
}

// On a route that does not offer their model, these coworkers fail until they are given another one.
function StoppedAlert({ region, stopped }: { region: AiRegion; stopped: OffRegionCoworker[] }) {
    const t = useTranslations('workspace.aiData')
    return (
        <Appear preset="collapse" show={stopped.length > 0} initial={false}>
            <Alert variant="warning" animated={false} glow={false} className="mt-1">
                <TriangleAlertIcon />
                <AlertDescription>
                    <span className="font-medium text-foreground">{t('region.missing', { count: stopped.length, region })}</span>
                    <span className="block truncate">{stopped.map(coworker => t('route.coworkerModel', { name: coworker.name, model: coworker.model })).join(', ')}</span>
                </AlertDescription>
            </Alert>
        </Appear>
    )
}

function RouteMark({ region }: { region: AiRegion }) {
    if (region !== 'global') return <RegionFlag region={region} className="h-6 w-8 shrink-0 rounded-[3px]" />
    return (
        <span className="flex h-6 w-8 shrink-0 items-center justify-center rounded-[3px] bg-brand text-white">
            <GlobeIcon className="size-[60%]" />
        </span>
    )
}
