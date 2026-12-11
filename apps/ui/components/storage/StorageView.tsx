'use client'

import { storageKindTotals, type MachineStorage } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { FreeNow, LargestFiles } from './StorageCleanup'
import { KindList } from './StorageKinds'
import { FreeDisabledReasonProvider, StorageBar, StorageHeadline, StorageLegend, StorageSkeleton, useFreeConfirm, type StorageViewProps } from './StorageParts'

type Tab = 'overview' | 'files'

// What fills the disk of the workspace's machine, and the way to free it: the Storage page of Settings.
export function StorageView(props: StorageViewProps) {
    if (!props.storage) return <StorageSkeleton />
    return <StoragePage {...props} storage={props.storage} />
}

function StoragePage({ storage, manage, onFree, freeDisabledReason }: StorageViewProps & { storage: MachineStorage }) {
    const t = useTranslations('storage.tabs')
    const totals = storageKindTotals(storage)
    const confirm = useFreeConfirm(onFree)
    const [tab, setTab] = useState<Tab>('overview')

    return (
        <FreeDisabledReasonProvider value={freeDisabledReason}>
            <div className="@container flex flex-col gap-5 p-4">
                <StorageHeadline storage={storage} manage={manage} bar={<StorageBar storage={storage} segments={totals} />} />
                <StorageLegend totals={totals} />
                <Tabs value={tab} onValueChange={value => setTab(value as Tab)}>
                    <TabsList>
                        <TabsTrigger value="overview">{t('overview')}</TabsTrigger>
                        <TabsTrigger value="files">{t('files')}</TabsTrigger>
                    </TabsList>
                </Tabs>
                {tab === 'overview' ? (
                    <>
                        <FreeNow storage={storage} onFree={confirm.ask} />
                        <KindList storage={storage} onFree={confirm.ask} />
                    </>
                ) : (
                    <LargestFiles storage={storage} onFree={confirm.ask} />
                )}
                {confirm.dialog}
            </div>
        </FreeDisabledReasonProvider>
    )
}
