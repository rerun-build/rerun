'use client'

import type { RegionPlace } from '@rerun/cloud/engines'
import { Appear, MOTION } from '@rerun/ui/motion'
import { PanelList, PanelRow, PanelSection, PanelToggle } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { GlobeIcon, LockIcon, MonitorIcon, ShieldAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AI_HELPERS, AI_REGIONS, helpersRunIn, type AiRegion } from '@rerun/contracts'

import { AI_HELPER_ICON, SavedMark, useLock, type AiDataProps } from './ai-data-parts'
import { AiRouteRows } from './AiRouteRows'
import { MachinePlace } from './MachinePlace'
import { RegionFlag } from './region-flags'

export type { AiDataProps } from './ai-data-parts'

// The route as cards, each on the grain of its flag: where an organization creates a workspace.
export function AiRegionChoice({ value, onChange, disabledReason, managedBy }: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    const lock = useLock({ disabledReason, managedBy })
    return <ChoiceCards label={t('region.title')} value={value.region} disabled={!!lock} onChange={region => onChange({ ...value, region })} options={AI_REGIONS.map(region => ({ value: region, label: t(`region.options.${region}.label`), summary: t(`region.options.${region}.summary`), visual: <RegionBand region={region} /> }))} />
}

function AiHelperToggles({ value, onChange, disabledReason, managedBy }: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    const runs = helpersRunIn(value.region)
    const lock = useLock({ disabledReason, managedBy }) ?? (runs ? undefined : t('helpers.offInEurope'))
    return (
        <>
            <PanelList>
                {AI_HELPERS.map(helper => (
                    <PanelToggle key={helper} icon={AI_HELPER_ICON[helper]} title={t(`helpers.uses.${helper}.label`)} description={t(`helpers.uses.${helper}.hint`)} checked={runs && value.helpers[helper]} onCheckedChange={on => onChange({ ...value, helpers: { ...value.helpers, [helper]: on } })} disabledReason={lock} />
                ))}
            </PanelList>
            <Appear preset="collapse" show={!runs || !value.helpers.screen} initial={false}>
                <Alert variant="danger" animated={false} glow={false} className="mt-1">
                    <ShieldAlertIcon />
                    <AlertDescription>{t('helpers.screenOff')}</AlertDescription>
                </Alert>
            </Appear>
        </>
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

type SavedGroup = 'route' | 'helpers'

// The route of the credit, then the features that read the workspace: the workspace's Privacy page and
// the organization's console.
export function AiDataSections(props: AiDataProps) {
    const t = useTranslations('workspace.aiData')
    // "Saved" shows beside the group that was just changed, once the save that follows it lands.
    const [changed, setChanged] = useState<{ group: SavedGroup; since: number | undefined }>({ group: 'route', since: props.savedAt })
    const savedAtOf = (group: SavedGroup) => (changed.group === group && props.savedAt !== changed.since ? props.savedAt : undefined)
    const changeFrom = (group: SavedGroup) => (next: AiDataProps['value']) => {
        setChanged({ group, since: props.savedAt })
        props.onChange(next)
    }
    return (
        <div className="flex flex-col gap-8">
            <AiRouteRows {...props} onChange={changeFrom('route')} savedAt={savedAtOf('route')} />
            <PanelSection label={t('helpers.title')} description={<SwapText text={helpersRunIn(props.value.region) ? t('helpers.hint') : t('helpers.offInEurope')} />} aside={<SavedMark at={savedAtOf('helpers')} />}>
                <AiHelperToggles {...props} onChange={changeFrom('helpers')} />
            </PanelSection>
        </div>
    )
}

export type ScreenRecordingProps = {
    on: boolean
    onChange: (on: boolean) => void
    // A member who is not an admin, or the organization that turned it off.
    disabledReason?: string
    // The organization that turned it off, said on the row itself: a tooltip alone is out of reach on touch.
    lockedBy?: string
    savedAt?: number
}

// Whether PostHog records the screen of the workspace's sessions. Its events and errors go out either way.
function ScreenRecording({ on, onChange, disabledReason, lockedBy, savedAt }: ScreenRecordingProps) {
    const t = useTranslations('workspace.aiData.replays')
    return (
        <PanelSection label={t('title')} description={t('hint')} aside={<SavedMark at={savedAt} />}>
            <PanelList>
                <PanelToggle icon={MonitorIcon} title={t('label')} description={lockedBy ?? t('description')} checked={on} onCheckedChange={onChange} disabledReason={disabledReason} />
            </PanelList>
        </PanelSection>
    )
}

// The Privacy page of Settings: who decides, where the machine stands, what the AI may do, then whether
// the screen is recorded (absent where nothing records it). `children`: the page's other sections, under the AI's.
export function AiDataPage({ machine, children, screenRecording, ...props }: AiDataProps & { machine: RegionPlace | null; children?: ReactNode; screenRecording?: ScreenRecordingProps }) {
    return (
        <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
            <LockLine disabledReason={props.disabledReason} managedBy={props.managedBy} />
            {machine && <MachinePlace place={machine} />}
            <AiDataSections {...props} />
            {children}
            {screenRecording && <ScreenRecording {...screenRecording} />}
        </div>
    )
}

// Why the page reads but does not change: an organization decides, or the person is not an admin.
function LockLine({ disabledReason, managedBy }: Pick<AiDataProps, 'disabledReason' | 'managedBy'>) {
    const t = useTranslations('workspace.aiData.lock')
    const tData = useTranslations('workspace.aiData')
    if (!managedBy && !disabledReason) return null
    return (
        <PanelList>
            <PanelRow icon={LockIcon} title={managedBy ? tData('managed', { organization: managedBy }) : disabledReason} description={managedBy ? t('managed') : t('member')} />
        </PanelList>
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
