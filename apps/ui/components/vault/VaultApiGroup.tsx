'use client'

import { useTranslations } from 'next-intl'
import type { VaultApi } from '@rerun/contracts'

import { Group } from '@/components/connections/AiProvidersPanel'

const AUTH_LABEL = { none: 'authNone', basic: 'authBasic', bearer: 'authBearer' } as const

// An API entry: where its coworkers may call and how. Its credentials are never shown, not even by name.
export function VaultApiGroup({ api }: { api: VaultApi }) {
    const t = useTranslations('vault.addApi')
    return (
        <Group title={t('url')}>
            <div className="space-y-2">
                <p className="break-all font-mono text-sm">{api.baseUrl}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                    {api.methods.map(method => (
                        <code key={method} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                            {method}
                        </code>
                    ))}
                    <span className="text-xs text-muted-foreground">· {t(AUTH_LABEL[api.auth.scheme])}</span>
                </div>
            </div>
        </Group>
    )
}
