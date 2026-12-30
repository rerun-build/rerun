import { useMemo } from 'react'
import { useTranslations } from 'use-intl'

import type { Connector } from '@/components/connectors/connectors-model'

import { HEALTH_CONNECTOR } from './health-model'
import { useSharedHealth } from './useHealthSharing'

// The phone's health data as a row of the Vault, which the hub's catalog knows nothing of.
export type VaultHealth = { connector: Connector; shared: boolean; access: { sharedWithAll: boolean; coworkerIds: string[] } }

export function useVaultHealth(): VaultHealth | null {
    const t = useTranslations('mobileConnectors.health')
    const { offered, shared } = useSharedHealth()
    return useMemo(() => (offered ? { connector: { ...HEALTH_CONNECTOR, summary: t('summary') }, shared: shared !== null, access: { sharedWithAll: shared?.access.everyone ?? false, coworkerIds: shared?.access.agentIds ?? [] } } : null), [offered, shared, t])
}
