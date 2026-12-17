'use client'

import { CustomModelList } from '@/components/connections/CustomModelList'
import { DetailBlock } from '@/components/connections/DetailBlock'
import { modelLabel } from '@/lib/engine/models'
import type { BoxConnection, UpdateBoxConnectionInput } from '@/lib/engine/types'
import { AZURE_QUOTA_REQUEST_URL } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

type AzureDeploymentsProps = {
    connection: BoxConnection
    onPatch: (patch: UpdateBoxConnectionInput) => void
}

// What an Azure resource adds to its connection's page: what each deployment may send a minute, the
// models the subscription had no quota for with the link to ask Microsoft, and a deployment made since.
export function AzureDeployments({ connection, onPatch }: AzureDeploymentsProps) {
    const t = useTranslations('connections.azure')
    const locale = useLocale()
    const deployments = connection.azure?.deployments ?? {}
    const limited = Object.entries(deployments).filter(([, deployment]) => deployment.requestsPerMinute !== undefined || deployment.tokensPerMinute !== undefined)
    const noQuota = connection.azure?.unavailable ?? []
    const compact = (value: number) => formatNumber(value, locale, { notation: 'compact' })

    return (
        <>
            {limited.length > 0 && (
                <DetailBlock title={t('limits')}>
                    <div className="space-y-0.5">
                        {limited.map(([name, deployment]) => (
                            <div key={name} className="flex items-center justify-between gap-3 py-1 text-xs">
                                <span className="truncate font-mono">{name}</span>
                                <span className="shrink-0 text-muted-foreground">{t('perMinute', { requests: compact(deployment.requestsPerMinute ?? 0), tokens: compact(deployment.tokensPerMinute ?? 0) })}</span>
                            </div>
                        ))}
                    </div>
                </DetailBlock>
            )}
            {noQuota.length > 0 && (
                <DetailBlock
                    title={t('noQuota')}
                    aside={
                        <a href={AZURE_QUOTA_REQUEST_URL} target="_blank" rel="noreferrer" className="text-xs text-foreground underline underline-offset-2">
                            {t('requestQuota')}
                        </a>
                    }
                >
                    <div className="space-y-0.5">
                        {noQuota.map(({ model }) => (
                            <p key={model} className="truncate py-1 text-xs text-muted-foreground">
                                {modelLabel(model)}
                            </p>
                        ))}
                    </div>
                </DetailBlock>
            )}
            <CustomModelList addLabel={t('addDeployment')} hint={t('addHint')} placeholder={t('deploymentPlaceholder')} models={[]} reserved={[...connection.models, ...Object.keys(deployments)]} onChange={added => onPatch({ models: [...connection.models, ...added] })} />
        </>
    )
}
