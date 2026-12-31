'use client'

import { storageKindTotals, type MachineStorage } from '@rerun/contracts'
import { PanelList, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { FreeNow, LargestFiles } from './StorageCleanup'
import { KindList } from './StorageKinds'
import { MakeRoom } from './StorageMakeRoom'
import { FreeDisabledReasonProvider, StorageBar, StorageHeadline, StorageLegend, StorageSkeleton, useFreeConfirm, type StorageViewProps } from './StorageParts'

// What fills the disk of the workspace's machine, and the way to free it: the Storage page of Settings,
// on one page. The disk, what goes without losing anything, what to look at to make room, what fills
// it, then the largest files (last: the bar of what is picked sticks to the bottom of the page).
export function StorageView(props: StorageViewProps) {
    if (!props.storage) return <StorageSkeleton />
    return <StoragePage {...props} storage={props.storage} />
}

function StoragePage({ storage, manage, onFree, freeDisabledReason, onAskChief }: StorageViewProps & { storage: MachineStorage }) {
    const t = useTranslations('storage.disk')
    const totals = storageKindTotals(storage)
    const confirm = useFreeConfirm(onFree)

    return (
        <FreeDisabledReasonProvider value={freeDisabledReason}>
            <div className="@container flex flex-1 flex-col px-4 pt-2 pb-8">
                <div className="flex flex-col gap-8 pb-8">
                    <PanelSection label={t('title')} description={t('hint')}>
                        <PanelList>
                            <div className="flex flex-col gap-4 p-4">
                                <StorageHeadline storage={storage} manage={manage} bar={<StorageBar storage={storage} segments={totals} />} />
                                <StorageLegend totals={totals} />
                            </div>
                        </PanelList>
                    </PanelSection>
                    <FreeNow storage={storage} onFree={confirm.ask} />
                    <MakeRoom storage={storage} onFree={confirm.ask} />
                    <KindList storage={storage} onFree={confirm.ask} onAskChief={onAskChief} />
                </div>
                <LargestFiles storage={storage} onFree={confirm.ask} />
                {confirm.dialog}
            </div>
        </FreeDisabledReasonProvider>
    )
}
