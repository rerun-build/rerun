'use client'

import { isStoragePackOffered } from '@rerun/cloud/billing'
import type { MachineSize } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { MeetingProviderMark } from '@/components/chat/meeting/MeetingBlock'
import { Button } from '@/components/ui/button'
import { useCan } from '@/hooks/useCan'
import { useBillingStore } from '@/stores/billing.store'
import { useSession } from '@/supabase/session/SessionProvider'

// A coworker sent into a call on a machine too small for one: the card names the size that runs calls,
// and whoever pays for the workspace switches to it from here.
export function MeetingNeedsMachineCard({ requiredSize }: { requiredSize: MachineSize }) {
    const { workspace } = useSession()
    const canPay = useCan('workspace.billing')
    const openBilling = useBillingStore(s => s.openBilling)
    const sellsMachines = !!workspace && isStoragePackOffered(workspace)
    return <MeetingNeedsMachineView requiredSize={requiredSize} onUpgrade={sellsMachines && canPay ? () => openBilling('machine', 'meeting_card') : undefined} />
}

export function MeetingNeedsMachineView({ requiredSize, onUpgrade }: { requiredSize: MachineSize; onUpgrade?: () => void }) {
    const t = useTranslations('chat.meeting.needsMachine')
    const tSizes = useTranslations('billing.machine.sizes')
    const size = tSizes(requiredSize)
    return (
        <Appear preset="rise" className="w-full max-w-md">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
                <MeetingProviderMark provider="meet" />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{t('title', { size })}</p>
                    <p className="truncate text-xs text-muted-foreground">{t('description')}</p>
                </div>
                {onUpgrade && (
                    <Button size="sm" onClick={onUpgrade} className="shrink-0">
                        {t('upgrade', { size })}
                    </Button>
                )}
            </div>
        </Appear>
    )
}
