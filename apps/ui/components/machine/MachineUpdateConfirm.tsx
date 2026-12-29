'use client'

import { useTranslations } from 'next-intl'
import { useTransition } from 'react'
import { toast } from 'sonner'

import { updateMachineAction } from '@/app/api/_actions/machine-update.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { useErrorText } from '@/hooks/useErrorText'
import { useMachineHealthStore } from '@/stores/machine-health.store'

// Every "Update workspace" button asks here first. Mounted once by the shell: the menu one of them sits
// in closes on the click.
export function MachineUpdateConfirm() {
    const t = useTranslations('layout.machineUpdate')
    const errorText = useErrorText()
    const open = useMachineHealthStore(s => s.confirmingUpdate)
    const setOpen = useMachineHealthStore(s => s.setConfirmingUpdate)
    const [pending, startUpdate] = useTransition()

    const update = () =>
        startUpdate(async () => {
            const result = await updateMachineAction().catch(() => ({ ok: false as const, code: 'updateMachineFailed' as const }))
            if (result.ok) useMachineHealthStore.getState().markUpdateWaiting()
            else toast.error(errorText(result))
            setOpen(false)
        })

    return (
        <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title={t('confirm.title')}
            description={t('confirm.description')}
            confirmLabel={t('confirm.action')}
            confirmVariant="default"
            pending={pending}
            onConfirm={event => {
                event.preventDefault()
                update()
            }}
        />
    )
}
