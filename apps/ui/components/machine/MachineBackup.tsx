'use client'

import type { MachineBackupView } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { Gauge, GlassStatus } from '@rerun/ui/primitives'
import { StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { TooltipLabeled } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useMachineHealthStore } from '@/stores/machine-health.store'

// With no last backup to go by, the arc only turns.
const TURNING_ARC = 0.25

function useBackupText(backup: MachineBackupView): { title: string; left: string | null } {
    const t = useTranslations('layout.machineBackup')
    if (backup === 'done') return { title: t('done'), left: null }
    if (backup.minutesLeft === null) return { title: t('running'), left: null }
    return { title: t('running'), left: backup.minutesLeft < 1 ? t('almostDone') : t('left', { minutes: Math.round(backup.minutesLeft) }) }
}

function BackupMark({ backup }: { backup: MachineBackupView }) {
    return (
        <span className="relative flex size-4.5 shrink-0 items-center justify-center">
            {backup === 'done' ? <GlassStatus size="sm" animated /> : <Gauge ratio={backup.progress ?? TURNING_ARC} className={cn('text-brand-text', backup.progress === null && 'motion-safe:animate-spin [animation-duration:1.6s]')} />}
        </span>
    )
}

function BackupLine({ backup, brief = false }: { backup: MachineBackupView; brief?: boolean }) {
    const { title, left } = useBackupText(backup)
    return (
        <StepTransition stepKey={backup === 'done' ? 'done' : 'running'} direction={1} variant="header" className="relative flex min-w-0 items-center gap-2">
            <BackupMark backup={backup} />
            <span className="min-w-0 truncate">
                <span className="font-medium text-foreground">{title}</span>
                {left && !brief && <span className="font-normal text-muted-foreground tabular-nums"> · {left}</span>}
            </span>
        </StepTransition>
    )
}

// The outline of the workspace's logo fills up, and says why on hover. `round` follows the
// board's round logo.
export function WorkspaceLogoBackup({ round = false }: { round?: boolean }) {
    const backup = useMachineHealthStore(s => s.backup)
    return (
        <Appear show={backup !== null} preset="fade" className="absolute -inset-[3px] text-brand-text">
            {backup && (
                <TooltipLabeled label={<BackupTooltipText backup={backup} />} side="bottom" sideOffset={6} collisionPadding={8}>
                    <span role="status" className="block size-full">
                        <LogoOutline progress={backup === 'done' ? 1 : backup.progress} round={round} />
                    </span>
                </TooltipLabeled>
            )}
        </Appear>
    )
}

function LogoOutline({ progress, round }: { progress: number | null; round: boolean }) {
    const arc = progress ?? TURNING_ARC
    const frame = { x: 1, y: 1, width: 30, height: 30, rx: round ? 15 : 9, fill: 'none', strokeWidth: 2 }
    return (
        <svg viewBox="0 0 32 32" aria-hidden className="size-full">
            <rect {...frame} className="stroke-current opacity-20" />
            <rect {...frame} strokeLinecap="round" pathLength={1} strokeDasharray={`${arc} ${1 - arc}`} className={cn('stroke-current transition-[stroke-dasharray] duration-(--motion-slow) ease-standard', progress === null && 'motion-safe:animate-outline-turn')} />
        </svg>
    )
}

function BackupTooltipText({ backup }: { backup: MachineBackupView }) {
    const { title, left } = useBackupText(backup)
    return (
        <span className="tabular-nums">
            {title}
            {left && ` · ${left}`}
        </span>
    )
}

// Over the composer, where the machine already speaks, without holding the message back.
export function BackupComposerNotice({ backup }: { backup: MachineBackupView }) {
    return (
        <div role="status" className="flex px-3 py-1.5 text-xs">
            <BackupLine backup={backup} />
        </div>
    )
}

// The machine's line in the workspace menu, too narrow for the minutes beside the machine's name.
export function BackupMenuState({ backup }: { backup: MachineBackupView }) {
    return (
        <span className="ms-auto shrink-0 text-xs">
            <BackupLine backup={backup} brief />
        </span>
    )
}
