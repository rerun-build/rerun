'use client'

import { useTranslations } from 'next-intl'
import { useTransition } from 'react'
import { toast } from 'sonner'

import { cancelMachineRestartAction } from '@/app/api/_actions/machine-restart.actions'
import { MachineNote } from '@/components/machine/MachineUpdate'
import { useMachineAway } from '@/components/machine/useMachineTransition'
import { useWorkingCoworkers } from '@/components/machine/useWorkingCoworkers'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
import { useErrorText } from '@/hooks/useErrorText'
import { ClockIcon, PowerIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useMachineHealthStore } from '@/stores/machine-health.store'

const NOTE_BUTTON = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'flex-1 justify-center focus:bg-muted')

export function useMachineRestart(): { canRestart: boolean; waiting: boolean } {
    const allowed = useCan('workspace.machine')
    const away = useMachineAway()
    const waiting = useMachineHealthStore(s => s.restartWaiting)
    return { canRestart: allowed && !away, waiting: allowed && !away && waiting }
}

// A quiet icon beside the machine's state. The question it opens lives outside the menu, which closes behind it.
export function RestartItem() {
    const t = useTranslations('layout.machineRestart')
    const setConfirming = useMachineHealthStore(s => s.setConfirmingRestart)
    return (
        <DropdownMenuItem
            data-glide="off"
            onSelect={() => setConfirming(true)}
            aria-label={t('actionLong')}
            title={t('actionLong')}
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon-xs' }), 'justify-center text-muted-foreground focus:bg-muted focus:text-foreground')}
        >
            <PowerIcon />
        </DropdownMenuItem>
    )
}

// A task that never ends would hold the restart back for good: it can still be started at once.
export function RestartNote() {
    const t = useTranslations('layout.machineRestart')
    const tCommon = useTranslations('common')
    const working = useWorkingCoworkers()
    const errorText = useErrorText()
    const setConfirming = useMachineHealthStore(s => s.setConfirmingRestart)
    const [pending, startCancel] = useTransition()

    const cancel = () =>
        startCancel(async () => {
            const result = await cancelMachineRestartAction().catch(() => ({ ok: false as const, code: 'restartMachineFailed' as const }))
            if (result.ok) useMachineHealthStore.getState().markRestart(null)
            else toast.error(errorText(result))
        })

    return (
        <MachineNote
            stepKey="waiting"
            icon={ClockIcon}
            title={t('waiting.title')}
            description={t('waiting.description', { count: working.length })}
            action={
                <div className="flex gap-1.5">
                    <DropdownMenuItem
                        data-glide="off"
                        disabled={pending}
                        onSelect={event => {
                            event.preventDefault()
                            cancel()
                        }}
                        className={NOTE_BUTTON}
                    >
                        {tCommon('cancel')}
                    </DropdownMenuItem>
                    <DropdownMenuItem data-glide="off" onSelect={() => setConfirming(true)} className={NOTE_BUTTON}>
                        {t('now')}
                    </DropdownMenuItem>
                </div>
            }
        />
    )
}
