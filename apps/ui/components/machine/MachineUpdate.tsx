'use client'

import type { MachineUpdateState } from '@rerun/contracts'
import { StepTransition } from '@rerun/ui/steps'
import { Appear } from '@rerun/ui/motion'
import { Icon, Stripes } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ComponentProps, ReactNode } from 'react'

import { useMachineUpdate, useMachineUpdateCard } from '@/components/machine/useMachineUpdate'
import { Button } from '@/components/ui/button'
import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { AlertTriangleIcon, ClockIcon, RefreshCwIcon, XIcon, type LucideIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useMachineHealthStore } from '@/stores/machine-health.store'

const ICON_OF = { available: RefreshCwIcon, waiting: ClockIcon, failed: AlertTriangleIcon } as const satisfies Record<MachineUpdateState, unknown>

function useUpdateText(update: MachineUpdateState) {
    const t = useTranslations('layout.machineUpdate')
    return { title: t(`${update}.title`), description: t(`${update}.description`) }
}

function MachineUpdateButton(props: Omit<ComponentProps<typeof Button>, 'onClick' | 'children'>) {
    const t = useTranslations('layout.machineUpdate')
    const setConfirming = useMachineHealthStore(s => s.setConfirmingUpdate)
    return (
        <Button size="sm" onClick={() => setConfirming(true)} {...props}>
            {t('action')}
        </Button>
    )
}

// A screen the machine is too old for offers the update itself, wherever the notice lives.
export function OutdatedMachineAction() {
    const update = useMachineUpdate()
    const t = useTranslations('layout.machineUpdate')
    if (update === 'waiting') return <p className="text-xs font-medium text-foreground">{t('waiting.title')}</p>
    return update ? <MachineUpdateButton /> : null
}

// In the machine's detail, over what it holds: what it waits for, or what it offers.
export function MachineNote({ stepKey, icon: Glyph, title, description, action }: { stepKey: string; icon: LucideIcon; title: string; description: string; action?: ReactNode }) {
    return (
        <div role="status" className="relative isolate flex flex-col gap-2.5 overflow-hidden rounded-lg bg-accent/60 p-2.5">
            <Stripes fade="center" className="-z-10" />
            <StepTransition stepKey={stepKey} direction={1} variant="header">
                <span className="flex items-start gap-2">
                    <Glyph aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                        <span className="block text-xs font-medium text-foreground">{title}</span>
                        <span className="block text-xs text-muted-foreground">{description}</span>
                    </span>
                </span>
            </StepTransition>
            {action}
        </div>
    )
}

export function MachineUpdateNote({ update, action }: { update: MachineUpdateState; action: ReactNode }) {
    const { title, description } = useUpdateText(update)
    return <MachineNote stepKey={update} icon={ICON_OF[update]} title={title} description={description} action={update !== 'waiting' && action} />
}

// Perched with the corner cards, at the foot of the list or in the board's corner. Unlike them, only
// its button acts: a click beside it must not ask to restart the machine. Once hidden, the dot and the
// menu keep the update.
export function MachineUpdateCard({ className }: { className?: string }) {
    const { shown, dismiss } = useMachineUpdateCard()
    return (
        <Appear show={shown !== null} preset="lift" className={cn('w-[min(18rem,calc(100cqw-2rem))]', className)}>
            {shown && <CardBody update={shown} onDismiss={dismiss} />}
        </Appear>
    )
}

function CardBody({ update, onDismiss }: { update: MachineUpdateState; onDismiss: () => void }) {
    const t = useTranslations('layout.machineUpdate')
    const { title, description } = useUpdateText(update)
    return (
        <div role="status" className="relative isolate overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <div className="relative flex h-16 items-center px-3 text-white">
                <ShaderBand colors={BRAND_BAND_COLORS} />
                <Icon icon={ICON_OF[update]} size="md" className="relative" />
                <Button size="icon-xs" variant="ghost" onClick={onDismiss} aria-label={t('dismiss')} className="absolute end-2 top-2 rounded-full bg-card text-foreground shadow-sm ring-1 ring-border hover:bg-card">
                    <XIcon />
                </Button>
            </div>
            <div className="flex flex-col gap-3 p-3 pt-2">
                <StepTransition stepKey={update} direction={1} variant="header">
                    <span className="block text-sm font-medium text-foreground">{title}</span>
                    <span className="block text-xs text-muted-foreground">{description}</span>
                </StepTransition>
                {update !== 'waiting' && <MachineUpdateButton className="w-full" />}
            </div>
        </div>
    )
}
