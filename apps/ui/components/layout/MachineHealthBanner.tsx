'use client'

import type { MachineAlertKind, MachineResources } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

import { MachineDiskAlertView, useMachineDiskAlert } from '@/components/layout/MachineDiskBanner'
import { MachineSaturationRecap } from '@/components/layout/MachineSaturationRecap'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { isStoragePackOffered } from '@/ee/lib/billing/plans'
import { useCan } from '@/hooks/useBoxAccess'
import { ServerIcon } from '@/lib/icons'
import { pickMachineAlert } from '@/lib/machine/machine-alert'
import { useBillingStore } from '@/stores/billing.store'
import { useBoardStore } from '@/stores/board.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'

export function MachineHealthBanner() {
    const resources = useMachineHealthStore(s => s.resources)
    const saturated = useMachineHealthStore(s => s.saturated)
    const disk = useMachineDiskAlert()
    const kind = pickMachineAlert(resources, saturated, disk)
    if (!kind) return <MachineSaturationRecap />
    if (kind === 'disk') return disk ? <MachineDiskAlertView alert={disk} cleanedMb={resources?.disk.cleanedMb} /> : null
    return <MachineLoadAlert kind={kind} resources={resources} />
}

function MachineLoadAlert({ kind, resources }: { kind: Exclude<MachineAlertKind, 'disk'>; resources: MachineResources | null }) {
    const t = useTranslations('layout.machineHealth')
    const locale = useLocale()
    const { workspace } = useSession()
    const canPay = useCan('workspace.billing')
    const openBilling = useBillingStore(s => s.openBilling)

    // A plan that sells no machine (a trial, the restricted lifetime plan, an organization, a
    // self-hosted server) has nothing to offer whoever pays, nor anything the others could ask them for.
    const sellsMachines = !!workspace && isStoragePackOffered(workspace)
    const canUpgrade = sellsMachines && canPay
    const canAskAdmin = sellsMachines && !canPay
    // Busy processors slow the coworkers down without stopping them: a warning, as on the mobile app.
    const warning = kind === 'cpu'

    const top = kind === 'memory' ? resources?.top?.[0] : undefined
    const topName = useBoardStore(s => (top ? s.agents.find(agent => agent.id === top.agentId)?.name : undefined))
    const limitGb = resources ? formatNumber(resources.memory.limitMb / 1024, locale, { maximumFractionDigits: 1 }) : ''

    return (
        <div className="shrink-0 px-2 pt-2 md:px-0 md:pt-0 md:pb-2">
            <Alert variant={warning ? 'warning' : 'danger'} stripes={!warning} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3">
                <ServerIcon className="size-4 shrink-0" />
                <div className="min-w-0 flex-1 basis-56">
                    <AlertTitle>{t(`${kind}.title`)}</AlertTitle>
                    <AlertDescription>
                        {kind === 'memory' ? t('memory.description', { limit: limitGb }) : t(`${kind}.description`)}
                        {top && topName ? <span className="block">{t('memory.top', { name: topName, size: formatNumber(top.memoryMb / 1024, locale, { maximumFractionDigits: 1 }) })}</span> : null}
                        {canAskAdmin ? <span className="block">{t('noUpgrade')}</span> : null}
                    </AlertDescription>
                </div>
                {canUpgrade && (
                    <Button size="sm" className="shrink-0" onClick={() => openBilling('machine', 'machine_health_banner')}>
                        {t('upgrade')}
                    </Button>
                )}
            </Alert>
        </div>
    )
}
