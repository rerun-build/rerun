'use client'

import { useTranslations } from 'next-intl'

import { BrokeredConnect, type BrokeredConnectProps } from '@/components/services/BrokeredConnect'

type ManagedConnectProps = BrokeredConnectProps & { provider: string; serverName: string }

// Connect a managed service: Rerun brokers the OAuth (one app), then runs the provider's API calls
// itself. The token lands on the engine.
export function ManagedConnect({ provider, ...props }: ManagedConnectProps) {
    const t = useTranslations('services.connect')
    return <BrokeredConnect {...props} channel="managed-oauth" startPath={`/api/oauth/managed/${provider}/start`} startFailed={t('startOAuthFailed')} />
}
