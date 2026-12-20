'use client'

import { MACHINE_SIZES, MACHINE_SPECS, type MachineReading } from '@rerun/contracts'
import { isStoragePackOffered } from '@rerun/cloud/billing'
import { MachineGauges, MachineUsage } from '@rerun/cloud/billing.client'
import { Appear } from '@rerun/ui/motion'
import { StatusDot, type StatusDotTone } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { RAISED, RAISED_CHIP } from '@/components/layout/workspace-menu/menu-surface'
import { useEtaText, type MachineTransitionEta } from '@/components/machine/MachineTransition'
import { useMachineAway, useMachineTransition } from '@/components/machine/useMachineTransition'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenuIcon, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
import { ChevronRightIcon, ServerIcon } from '@/lib/icons'
import { isMachineAway, isMachineStrained, machineMood, type MachineMood } from '@/lib/machine/machine-mood'
import { cn } from '@/lib/utils'
import { useBillingStore } from '@/stores/billing.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'

const LINE = 'h-10 w-full gap-2 rounded-[10px] px-2.5'

// Lit while its detail is open, the line keeps the lifted shadow of a chip under the pointer.
const LINE_OPEN = 'data-[state=open]:bg-popover-raised data-[state=open]:shadow-(--shadow-popover-raised-hover)'

function toneOf(mood: MachineMood): StatusDotTone {
    if (mood === 'running') return 'success'
    if (mood === 'full') return 'destructive'
    if (mood === 'archived') return 'muted'
    return isMachineStrained(mood) ? 'warning' : 'brand'
}

function MoodDot({ mood }: { mood: MachineMood }) {
    return <StatusDot tone={toneOf(mood)} pulse={isMachineAway(mood) && mood !== 'archived'} />
}

function MoodLabel({ mood, className }: { mood: MachineMood; className?: string }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    return (
        <span className={cn('flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground', className)}>
            <MoodDot mood={mood} />
            {t(`state.${mood}`)}
        </span>
    )
}

// The server with the state's dot on its corner: it lifts with the line under the pointer.
function MachineMark({ mood }: { mood: MachineMood }) {
    return (
        <DropdownMenuIcon pose="lift" className="relative text-muted-foreground">
            <ServerIcon />
            <span className="absolute -end-1 -bottom-1 flex rounded-full bg-popover-raised p-0.5">
                <MoodDot mood={mood} />
            </span>
        </DropdownMenuIcon>
    )
}

function MachineLine({ mood, reading }: { mood: MachineMood; reading: MachineReading }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    return (
        <div className="flex min-w-0 flex-1 items-center gap-2">
            <MachineMark mood={mood} />
            <span className="truncate text-sm font-medium text-foreground">{t('name', { size: reading.size })}</span>
            <span className="sr-only">{t(`state.${mood}`)}</span>
            {isMachineAway(mood) ? (
                <span className="ms-auto shrink-0 text-xs text-muted-foreground" aria-hidden>
                    {t(`state.${mood}`)}
                </span>
            ) : (
                <MachineGauges size={reading.size} diskGib={reading.diskGib} machine={reading} className="ms-auto shrink-0" />
            )}
        </div>
    )
}

function EtaLine({ eta }: { eta: MachineTransitionEta }) {
    return <span className="block tabular-nums">{useEtaText(eta)}</span>
}

function AwayNote({ mood }: { mood: Exclude<MachineMood, 'running' | 'memory' | 'disk' | 'full'> }) {
    const t = useTranslations('layout.machineState')
    const eta = useMachineTransition()?.eta ?? null
    return (
        <p className="rounded-lg bg-popover-sunken px-2.5 py-2 text-xs text-muted-foreground">
            {t(`${mood}.description`)}
            {eta && <EtaLine eta={eta} />}
        </p>
    )
}

// The size and the specs, how full the machine is, and the way to a larger one. Under the line on a
// phone, which already names the machine: there only its state and specs open the detail.
function MachineDetail({ mood, reading, inline }: { mood: MachineMood; reading: MachineReading; inline: boolean }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    const tStorage = useTranslations('storage')
    const { workspace } = useSession()
    const canBill = useCan('workspace.billing')
    const openBilling = useBillingStore(s => s.openBilling)
    const spec = MACHINE_SPECS[reading.size]
    const specs = t('specs', { vcpus: spec.vcpus, memory: spec.memoryGib })
    // A plan that sells no machine (a trial, an organization, the restricted lifetime plan) has no larger one to offer.
    const canUpgrade = canBill && !!workspace && isStoragePackOffered(workspace)
    const strained = isMachineStrained(mood)
    // The largest machine has no size above it: only its storage grows.
    const largest = reading.size === MACHINE_SIZES[MACHINE_SIZES.length - 1]

    return (
        <div className="flex flex-col gap-3 p-1.5">
            {inline ? (
                <div className="flex min-w-0 items-center justify-between gap-3">
                    <MoodLabel mood={mood} />
                    <span className="truncate text-xs text-muted-foreground tabular-nums">{specs}</span>
                </div>
            ) : (
                <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{t('name', { size: reading.size })}</span>
                        <span className="block truncate text-xs text-muted-foreground tabular-nums">{specs}</span>
                    </span>
                    <MoodLabel mood={mood} className="pt-0.5" />
                </div>
            )}
            {isMachineAway(mood) ? <AwayNote mood={mood} /> : <MachineUsage size={reading.size} diskGib={reading.diskGib} machine={reading} />}
            {!isMachineAway(mood) && canUpgrade && (
                <DropdownMenuItem
                    onSelect={() => openBilling('machine', 'workspace_menu')}
                    className={cn(buttonVariants({ variant: strained ? 'default' : 'outline', size: 'sm' }), 'w-full justify-center', strained ? 'focus:bg-primary/90 focus:text-primary-foreground' : 'focus:bg-muted')}
                >
                    {largest ? tStorage('headline.addStorage') : t('upgrade')}
                </DropdownMenuItem>
            )}
        </div>
    )
}

// The workspace's machine on one raised line between the header and the list: its state on the
// server's corner, its size and three short gauges. It opens its detail beside the menu, or under the
// line on a phone. A self-hosted server reads no size: the line then says the state alone.
export function WorkspaceMenuMachineCard({ isMobile }: { isMobile: boolean }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    const { workspace } = useSession()
    const away = useMachineAway()
    const resources = useMachineHealthStore(s => s.resources)
    const saturated = useMachineHealthStore(s => s.saturated)
    const reading = useMachineHealthStore(s => (s.machine && s.machine.workspaceId === workspace?.id ? s.machine.reading : null))
    const [unfolded, setUnfolded] = useState(false)
    const mood = machineMood(resources, saturated, away, reading)

    if (!reading)
        return (
            <div role="status" className={cn('flex items-center', LINE, RAISED)}>
                <MachineMark mood={mood} />
                <span className="truncate text-sm font-medium text-foreground">{t('title')}</span>
                <MoodLabel mood={mood} className="ms-auto" />
            </div>
        )

    if (isMobile)
        return (
            <div className="flex flex-col gap-1.5">
                <DropdownMenuItem
                    aria-expanded={unfolded}
                    onSelect={event => {
                        event.preventDefault()
                        setUnfolded(value => !value)
                    }}
                    className={cn(LINE, RAISED_CHIP, unfolded && 'shadow-(--shadow-popover-raised-hover)')}
                >
                    <MachineLine mood={mood} reading={reading} />
                    <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard', unfolded && 'rotate-90')} />
                </DropdownMenuItem>
                <Appear preset="collapse" show={unfolded} initial={false}>
                    <div className={cn('rounded-[10px]', RAISED)}>
                        <MachineDetail mood={mood} reading={reading} inline />
                    </div>
                </Appear>
            </div>
        )

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className={cn(LINE, RAISED_CHIP, LINE_OPEN, '[&>svg:last-child]:size-3.5 [&>svg:last-child]:text-muted-foreground')}>
                <MachineLine mood={mood} reading={reading} />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
                <MachineDetail mood={mood} reading={reading} inline={false} />
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}
