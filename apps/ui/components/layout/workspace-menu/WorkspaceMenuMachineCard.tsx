'use client'

import { isMachineAway, isMachineStrained, MACHINE_SIZES, MACHINE_SPECS, machineMood, machineMoodTone, type MachineMood, type MachineReading, type MachineUpdateState } from '@rerun/contracts'
import { isStoragePackOffered } from '@rerun/cloud/billing'
import { MachineGauges, MachineUsage } from '@rerun/cloud/billing.client'
import { Appear } from '@rerun/ui/motion'
import { StatusDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { RAISED, RAISED_CHIP } from '@/components/layout/workspace-menu/menu-surface'
import { BackupMenuState } from '@/components/machine/MachineBackup'
import { useEtaText, type MachineTransitionEta } from '@/components/machine/MachineTransition'
import { RestartItem, RestartNote, useMachineRestart } from '@/components/machine/MachineRestart'
import { MachineUpdateNote } from '@/components/machine/MachineUpdate'
import { useMachineAway, useMachineTransition } from '@/components/machine/useMachineTransition'
import { useMachineUpdate } from '@/components/machine/useMachineUpdate'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenuIcon, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
import { ChevronRightIcon, ServerIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBillingStore } from '@/stores/billing.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'

const LINE = 'h-10 w-full gap-2 rounded-[10px] px-2.5'

// Lit while its detail is open, the line keeps the lifted shadow of a chip under the pointer.
const LINE_OPEN = 'data-[state=open]:shadow-(--shadow-popover-raised-hover)'

function MoodDot({ mood }: { mood: MachineMood }) {
    return <StatusDot tone={machineMoodTone(mood)} pulse={isMachineAway(mood) && mood !== 'archived'} />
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

function MachineLine({ mood, reading, update }: { mood: MachineMood; reading: MachineReading; update: MachineUpdateState | null }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    const tUpdate = useTranslations('layout.machineUpdate')
    const tRestart = useTranslations('layout.machineRestart')
    const { waiting } = useMachineRestart()
    const backup = useMachineHealthStore(s => s.backup)
    return (
        <div className="flex min-w-0 flex-1 items-center gap-2">
            <MachineMark mood={mood} />
            <span className="truncate text-sm font-medium text-foreground">{t('name', { size: reading.size })}</span>
            <span className="sr-only">{t(`state.${mood}`)}</span>
            {isMachineAway(mood) ? (
                <span className="ms-auto shrink-0 text-xs text-muted-foreground" aria-hidden>
                    {t(`state.${mood}`)}
                </span>
            ) : backup ? (
                <BackupMenuState backup={backup} />
            ) : waiting ? (
                <span className="ms-auto shrink-0 text-xs text-muted-foreground">{tRestart('waiting.short')}</span>
            ) : update ? (
                <span className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                    {update !== 'waiting' && <StatusDot tone="destructive" />}
                    {tUpdate(`${update}.short`)}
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

// The question it opens lives outside the menu, which closes behind it.
function UpdateItem() {
    const t = useTranslations('layout.machineUpdate')
    const setConfirming = useMachineHealthStore(s => s.setConfirmingUpdate)
    return (
        <DropdownMenuItem data-glide="off" onSelect={() => setConfirming(true)} className={cn(buttonVariants({ size: 'sm' }), 'w-full justify-center focus:bg-primary/90 focus:text-primary-foreground')}>
            {t('action')}
        </DropdownMenuItem>
    )
}

// The size and the specs, how full the machine is, and the way to a larger one. Under the line on a
// phone, which already names the machine: there only its state and specs open the detail.
function MachineDetail({ mood, reading, update, inline }: { mood: MachineMood; reading: MachineReading; update: MachineUpdateState | null; inline: boolean }) {
    const t = useTranslations('layout.workspaceMenu.machine')
    const tStorage = useTranslations('storage')
    const { workspace } = useSession()
    const canBill = useCan('workspace.billing')
    const openBilling = useBillingStore(s => s.openBilling)
    const spec = MACHINE_SPECS[reading.size]
    const specs = t('specs', { vcpus: spec.vcpus, memory: spec.memoryGib })
    // A plan that sells no machine (a trial, an organization, the restricted lifetime plan) has no larger one to offer.
    const canUpgrade = canBill && !!workspace && isStoragePackOffered(workspace)
    const { canRestart, waiting } = useMachineRestart()
    const offersRestart = canRestart && !waiting
    const strained = isMachineStrained(mood)
    // The largest machine has no size above it: only its storage grows.
    const largest = reading.size === MACHINE_SIZES[MACHINE_SIZES.length - 1]

    return (
        <div className="flex flex-col gap-3 p-1.5">
            {inline ? (
                <div className="flex min-w-0 items-center justify-between gap-3">
                    <span className="flex shrink-0 items-center gap-1.5">
                        <MoodLabel mood={mood} />
                        {offersRestart && <RestartItem />}
                    </span>
                    <span className="truncate text-xs text-muted-foreground tabular-nums">{specs}</span>
                </div>
            ) : (
                <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{t('name', { size: reading.size })}</span>
                        <span className="block truncate text-xs text-muted-foreground tabular-nums">{specs}</span>
                    </span>
                    <span className={cn('flex shrink-0 items-center gap-1', offersRestart ? '-me-1' : 'pt-0.5')}>
                        <MoodLabel mood={mood} />
                        {offersRestart && <RestartItem />}
                    </span>
                </div>
            )}
            {waiting && <RestartNote />}
            {update && !waiting && <MachineUpdateNote update={update} action={<UpdateItem />} />}
            {isMachineAway(mood) ? <AwayNote mood={mood} /> : <MachineUsage size={reading.size} diskGib={reading.diskGib} machine={reading} />}
            {!isMachineAway(mood) && canUpgrade && (
                <DropdownMenuItem
                    data-glide="off"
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
    const backup = useMachineHealthStore(s => s.backup)
    const update = useMachineUpdate()
    const [unfolded, setUnfolded] = useState(false)
    const mood = machineMood(resources, saturated, away, reading)

    if (!reading)
        return (
            <div role="status" className={cn('flex items-center', LINE, RAISED)}>
                <MachineMark mood={mood} />
                <span className="truncate text-sm font-medium text-foreground">{t('title')}</span>
                {backup && !isMachineAway(mood) ? <BackupMenuState backup={backup} /> : <MoodLabel mood={mood} className="ms-auto" />}
            </div>
        )

    if (isMobile)
        return (
            <div className="flex flex-col gap-1.5">
                <DropdownMenuItem
                    data-glide="off"
                    aria-expanded={unfolded}
                    onSelect={event => {
                        event.preventDefault()
                        setUnfolded(value => !value)
                    }}
                    className={cn(LINE, RAISED_CHIP, unfolded && 'shadow-(--shadow-popover-raised-hover)')}
                >
                    <MachineLine mood={mood} reading={reading} update={update} />
                    <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard', unfolded && 'rotate-90')} />
                </DropdownMenuItem>
                <Appear preset="collapse" show={unfolded} initial={false}>
                    <div className={cn('rounded-[10px]', RAISED)}>
                        <MachineDetail mood={mood} reading={reading} update={update} inline />
                    </div>
                </Appear>
            </div>
        )

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger data-glide="off" className={cn(LINE, RAISED_CHIP, LINE_OPEN, '[&>svg:last-child]:size-3.5 [&>svg:last-child]:text-muted-foreground')}>
                <MachineLine mood={mood} reading={reading} update={update} />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
                <MachineDetail mood={mood} reading={reading} update={update} inline={false} />
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}
