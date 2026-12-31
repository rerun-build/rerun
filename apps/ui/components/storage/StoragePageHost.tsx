'use client'

import { freedSettled, shownStorage, targetRefs, type MachineStorageView, type StorageRef, type StorageTarget } from '@rerun/contracts'
import { EmptyState } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'

import { freeMachineStorageAction, readMachineStorageAction } from '@/app/api/_actions/storage.actions'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'
import { OutdatedMachineAction } from '@/components/machine/MachineUpdate'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { ServerIcon } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useSettingsStore } from '@/stores/settings.store'

import { StorageSkeleton, type ManageMachine } from './StorageParts'
import { StorageView } from './StorageView'

// Asks again this often while the engine measures: walking a full disk takes a few seconds.
const MEASURING_POLL_MS = 3000
// Otherwise the page follows what fills the disk at the pace the engine measures it.
const IDLE_POLL_MS = 60_000

// The Storage page of Settings, fed by the engine of the workspace's machine.
export function StoragePageHost() {
    const t = useTranslations('storage')
    const [view, setView] = useState<MachineStorageView | null>(null)
    const openBilling = useBillingStore(s => s.openBilling)
    const closeSettings = useSettingsStore(s => s.setOpen)
    const askForeman = useForemanStore(s => s.askForeman)
    const chiefOfStaff = useHasChiefOfStaff()

    // What was freed stays off the page until the engine has measured the disk again without it.
    const [pending, setPending] = useState<StorageRef[]>([])
    const freeing = useRef(0)
    const accept = useCallback((next: MachineStorageView) => {
        if (freedSettled(next, freeing.current)) setPending([])
        setView(next)
    }, [])

    const read = useCallback(async (fresh = false) => accept(await readMachineStorageAction(fresh)), [accept])
    useVisibleInterval(read, view?.measuring || !view ? MEASURING_POLL_MS : IDLE_POLL_MS)

    const onFree = async (target: StorageTarget) => {
        const refs = targetRefs(target)
        if (refs.length === 0) return
        setPending(current => [...current, ...refs])
        freeing.current += 1
        try {
            const next = await freeMachineStorageAction(refs)
            freeing.current -= 1
            accept(next)
        } catch {
            freeing.current -= 1
            toast.error(t('freeFailed'))
            await read(true)
        }
    }

    if (!view) return <StorageSkeleton />
    if (view.state !== 'ready') return <EmptyState icon={ServerIcon} title={t(`error.${view.state}.title`)} description={t(`error.${view.state}.description`)} action={view.state === 'outdated' && <OutdatedMachineAction />} />

    const manage: ManageMachine = view.addStorage
        ? {
              onClick: () => {
                  closeSettings(false)
                  openBilling('machine', 'storage_page')
              },
              disabledReason: view.addStorage === 'adminOnly' ? t('addStorageAdminOnly') : undefined,
          }
        : null
    const askChief = () => {
        closeSettings(false)
        askForeman(t('home.prompt'))
    }
    return <StorageView storage={view.storage && shownStorage(view.storage, pending)} manage={manage} onFree={target => void onFree(target)} freeDisabledReason={view.canFree ? undefined : t('freeAdminOnly')} onAskChief={chiefOfStaff ? askChief : undefined} />
}
