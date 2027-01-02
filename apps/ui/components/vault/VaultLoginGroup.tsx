'use client'

import { useTranslations } from 'next-intl'
import type { VaultLogin } from '@rerun/contracts'

import { Group } from '@/components/connections/AiProvidersPanel'

// The account a coworker made on a site: where its password is typed. Its email is the entry's account.
export function VaultLoginGroup({ login }: { login: VaultLogin }) {
    const t = useTranslations('vault.detail')
    return (
        <Group title={t('site')}>
            <p className="break-all font-mono text-sm">{login.site}</p>
        </Group>
    )
}
