'use client'

import type { MachineRestartMode } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { useTransition, type ReactNode } from 'react'
import { toast } from 'sonner'

import { restartMachineAction } from '@/app/api/_actions/machine-restart.actions'
import { useWorkingCoworkers } from '@/components/machine/useWorkingCoworkers'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { useErrorText } from '@/hooks/useErrorText'
import { useMachineHealthStore } from '@/stores/machine-health.store'

type QuestionProps = { working: string[]; pending: boolean; onRestart: (mode: MachineRestartMode) => void }

const FACES_SHOWN = 5

function Faces({ working }: { working: string[] }) {
    return (
        <AnimatedList className="flex -space-x-2">
            {working.slice(0, FACES_SHOWN).map(agentId => (
                <AnimatedListItem key={agentId}>
                    <CoworkerFace agentId={agentId} size={36} act="working" alive />
                </AnimatedListItem>
            ))}
        </AnimatedList>
    )
}

// Mounted once by the shell: the menu it is opened from closes on the click.
export function MachineRestartConfirm() {
    const t = useTranslations('layout.machineRestart')
    const errorText = useErrorText()
    const open = useMachineHealthStore(s => s.confirmingRestart)
    const setOpen = useMachineHealthStore(s => s.setConfirmingRestart)
    const working = useWorkingCoworkers()
    const [pending, startRestart] = useTransition()
    const Question = working.length === 0 ? IdleQuestion : BusyQuestion

    const restart = (mode: MachineRestartMode) =>
        startRestart(async () => {
            const result = await restartMachineAction(mode).catch(() => ({ ok: false as const, code: 'restartMachineFailed' as const }))
            if (result.ok) useMachineHealthStore.getState().markRestart(result.state)
            else toast.error(errorText(result))
            setOpen(false)
            // The board saw nobody at work, the machine did: the restart they expected now has to wait.
            if (result.ok && result.state === 'waiting' && working.length === 0) toast(t('waiting.title'), { description: t('waiting.description', { count: 0 }) })
        })

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <Question working={working} pending={pending} onRestart={restart} />
        </AlertDialog>
    )
}

// Asks for `idle`, so work the board does not show is waited for, never cut unannounced. Once that wait
// is on, asking again means now.
function IdleQuestion({ pending, onRestart }: QuestionProps) {
    const waiting = useMachineHealthStore(s => s.restartWaiting)
    const t = useTranslations('layout.machineRestart')
    const tCommon = useTranslations('common')
    return (
        <AlertDialogContent size="sm">
            <AlertDialogHeader>
                <AlertDialogTitle>{t('title')}</AlertDialogTitle>
                <AlertDialogDescription>{t('idle')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel disabled={pending}>{tCommon('cancel')}</AlertDialogCancel>
                <RestartButton mode={waiting ? 'now' : 'idle'} pending={pending} onRestart={onRestart}>
                    {t('action')}
                </RestartButton>
            </AlertDialogFooter>
        </AlertDialogContent>
    )
}

// Once the wait is on, only cutting it short is left to choose.
function BusyQuestion({ working, pending, onRestart }: QuestionProps) {
    const waiting = useMachineHealthStore(s => s.restartWaiting)
    const t = useTranslations('layout.machineRestart')
    const tCommon = useTranslations('common')
    return (
        <AlertDialogContent size="lg">
            <Faces working={working} />
            <AlertDialogHeader className="place-items-start text-start">
                <AlertDialogTitle>{t('title')}</AlertDialogTitle>
                <AlertDialogDescription>{t('stops', { count: working.length })}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel variant="ghost" className="sm:me-auto" disabled={pending}>
                    {tCommon('cancel')}
                </AlertDialogCancel>
                <RestartButton mode="now" variant={waiting ? undefined : 'outline'} pending={pending} onRestart={onRestart}>
                    {t('now')}
                </RestartButton>
                {!waiting && (
                    <RestartButton mode="idle" pending={pending} onRestart={onRestart}>
                        {t('whenIdle')}
                    </RestartButton>
                )}
            </AlertDialogFooter>
        </AlertDialogContent>
    )
}

// The question stays open until the machine has answered.
function RestartButton({ mode, variant, pending, onRestart, children }: Pick<QuestionProps, 'pending' | 'onRestart'> & { mode: MachineRestartMode; variant?: 'outline'; children: ReactNode }) {
    return (
        <AlertDialogAction
            variant={variant}
            disabled={pending}
            onClick={event => {
                event.preventDefault()
                onRestart(mode)
            }}
        >
            {children}
        </AlertDialogAction>
    )
}
