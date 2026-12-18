'use client'

import { Appear, MOTION } from '@rerun/ui/motion'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { GlobeIcon, LockIcon, ShieldAlertIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AI_HELPERS, AI_REGIONS, helpersRunIn, type AiDataSettings, type AiHelper, type AiRegion } from '@rerun/contracts'

import { RegionFlag } from './region-flags'

export type AiDataProps = {
    value: AiDataSettings
    onChange: (next: AiDataSettings) => void
    // A member who is not an admin.
    disabledReason?: string
    // A workspace whose organization decides.
    managedBy?: string
    // The coworkers whose model a regional route does not offer, by route.
    offRegion?: Partial<Record<AiRegion, string[]>>
}

function useLock({ disabledReason, managedBy }: Pick<AiDataProps, 'disabledReason' | 'managedBy'>) {
    const t = useTranslations('workspace.aiData')
    return disabledReason ?? (managedBy ? t('managed', { organization: managedBy }) : undefined)
}

function ManagedLine({ managedBy }: { managedBy?: string }) {
    const t = useTranslations('workspace.aiData')
    if (!managedBy) return null
    return (
        <p className="flex items-center gap-1.5 px-4 pt-4 text-xs text-muted-foreground">
            <LockIcon className="size-3.5" />
            {t('managed', { organization: managedBy })}
        </p>
    )
}

export function AiRegionChoice({ value, onChange, disabledReason, managedBy, offRegion = {} }: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    const lock = useLock({ disabledReason, managedBy })
    const missing = value.region === 'global' ? [] : (offRegion[value.region] ?? [])
    return (
        <div>
            <ChoiceCards
                label={t('region.title')}
                value={value.region}
                disabled={!!lock}
                onChange={region => onChange({ ...value, region })}
                options={AI_REGIONS.map(region => ({ value: region, label: t(`region.options.${region}.label`), summary: t(`region.options.${region}.summary`), visual: <RegionBand region={region} /> }))}
            />
            <Appear preset="collapse" show={missing.length > 0} initial={false}>
                <Alert variant="warning" animated={false} glow={false} className="mt-3">
                    <TriangleAlertIcon />
                    <AlertDescription>
                        <span className="font-medium text-foreground">{t('region.missing', { count: missing.length, region: value.region })}</span>
                        <span className="block truncate">{missing.join(', ')}</span>
                    </AlertDescription>
                </Alert>
            </Appear>
        </div>
    )
}

function AiHelperSwitches({ value, onChange, disabledReason, managedBy }: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    const runs = helpersRunIn(value.region)
    const lock = useLock({ disabledReason, managedBy }) ?? (runs ? undefined : t('helpers.offInEurope'))
    const isOn = (helper: AiHelper) => runs && value.helpers[helper]
    return (
        <PanelList>
            {AI_HELPERS.map(helper => (
                <div key={helper}>
                    <PanelRow
                        title={t(`helpers.uses.${helper}.label`)}
                        description={t(`helpers.uses.${helper}.hint`)}
                        actions={
                            <TooltipDisabledReason reason={lock}>
                                <Switch checked={isOn(helper)} disabled={!!lock} onCheckedChange={on => onChange({ ...value, helpers: { ...value.helpers, [helper]: on } })} aria-label={t(`helpers.uses.${helper}.label`)} />
                            </TooltipDisabledReason>
                        }
                    />
                    {helper === 'screen' && (
                        <Appear preset="collapse" show={!isOn(helper)} initial={false}>
                            <Alert variant="danger" animated={false} glow={false} className="mt-2">
                                <ShieldAlertIcon />
                                <AlertDescription>{t('helpers.screenOff')}</AlertDescription>
                            </Alert>
                        </Appear>
                    )}
                </div>
            ))}
        </PanelList>
    )
}

// Back colour first, then the colours the grain moves through, as ShaderBand reads them.
const REGION_BAND: Record<AiRegion, string[]> = {
    global: BRAND_BAND_COLORS,
    eu: ['#0a1d5c', '#112f95', '#f6cd46', '#2f50c8'],
    us: ['#0f2347', '#a62842', '#102d5e', '#e8eef7'],
}

function RegionMark({ region, className }: { region: AiRegion; className: string }) {
    if (region !== 'global') return <RegionFlag region={region} className={cn('shrink-0 rounded-[3px]', className)} />
    return (
        <span className={cn('flex shrink-0 items-center justify-center rounded-[3px] bg-brand text-white', className)}>
            <GlobeIcon className="size-[60%]" />
        </span>
    )
}

// A band of grain in the flag's colours above the name, inset by the card's ring so its edge stays drawn.
function RegionBand({ region }: { region: AiRegion }) {
    return (
        <span className="relative -mx-[calc(0.75rem-1px)] -mt-[calc(0.625rem-1px)] mb-2 flex h-16 items-center justify-center overflow-hidden rounded-t-[calc(var(--radius-lg)-1px)]">
            <ShaderBand colors={REGION_BAND[region]} fade={false} />
            <RegionMark region={region} className="relative h-6 w-8 shadow-md" />
        </span>
    )
}

// A line whose words change in place: the old one fades out before the new one fades in.
function SwapText({ text }: { text: string }) {
    return (
        <AnimatePresence mode="wait" initial={false}>
            <motion.span key={text} {...MOTION.fade} className="block">
                {text}
            </motion.span>
        </AnimatePresence>
    )
}

export function AiDataSections(props: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    return (
        <div className="space-y-8">
            <PanelSection label={t('region.title')} description={t('region.hint')}>
                <AiRegionChoice {...props} />
            </PanelSection>
            <PanelSection label={t('helpers.title')} description={<SwapText text={helpersRunIn(props.value.region) ? t('helpers.hint') : t('helpers.offInEurope')} />}>
                <AiHelperSwitches {...props} />
            </PanelSection>
        </div>
    )
}

// The Privacy page of the Settings dialog.
export function AiDataPage(props: AiDataProps) {
    return (
        <>
            <ManagedLine managedBy={props.managedBy} />
            <div className="p-4">
                <AiDataSections {...props} />
            </div>
        </>
    )
}

// The organization's console: the same choices, as the default of its workspaces.
export function OrganizationAiData({ workspacesMayChange, ...props }: AiDataProps & { workspacesMayChange: { value: boolean; onChange: (value: boolean) => void } }) {
    const t = useTranslations('workspace.aiData')
    return (
        <div className="space-y-8">
            <AiDataSections {...props} />
            <PanelRow
                title={t('workspacesMayChange.label')}
                description={t('workspacesMayChange.hint')}
                actions={
                    <TooltipDisabledReason reason={props.disabledReason}>
                        <Switch checked={workspacesMayChange.value} onCheckedChange={workspacesMayChange.onChange} disabled={!!props.disabledReason} aria-label={t('workspacesMayChange.label')} />
                    </TooltipDisabledReason>
                }
            />
        </div>
    )
}
