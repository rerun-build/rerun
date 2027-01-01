'use client'

import { track } from '@rerun/analytics/client'
import type { OrganizationApiAccess } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { McpConsentShell } from '@/components/auth/McpConsentShell'
import { ChoiceCards } from '@/components/ui/choice-cards'
import type { ConsentedAuthorization } from '@/lib/mcp/oauth-server'

import { approveOrganizationMcpAuthorization } from './actions'

export type ConsentOrganization = { id: string; name: string; active: boolean }

type Props = { authorization: ConsentedAuthorization; client: string; host: string; denyUrl: string; account: string | null; organizations: ConsentOrganization[] }

export function OrganizationMcpConsent({ authorization, client, host, denyUrl, account, organizations }: Props) {
    const t = useTranslations('auth.mcpConsent')
    const tKey = useTranslations('organization.api.dialog')
    const [access, setAccess] = useState<OrganizationApiAccess>('write')
    return (
        <McpConsentShell
            client={client}
            host={host}
            denyUrl={denyUrl}
            account={account}
            subtitle={t('organization.body', { client, account: account ?? '' })}
            targetLabel={t('organization.label')}
            targets={organizations.map(organization => ({ id: organization.id, name: organization.name, blocked: organization.active ? null : t('organization.suspended') }))}
            empty={{ title: t('organization.emptyTitle'), body: t('organization.emptyBody') }}
            revokeLater={t('organization.revokeLater', { client })}
            access={
                <div className="space-y-2">
                    <span className="block px-1 text-sm font-medium">{tKey('access')}</span>
                    <ChoiceCards
                        label={tKey('access')}
                        value={access}
                        onChange={setAccess}
                        options={[
                            { value: 'read', label: tKey('read.label'), summary: tKey('read.summary') },
                            { value: 'write', label: tKey('write.label'), summary: tKey('write.summary') },
                        ]}
                    />
                </div>
            }
            onAllow={async organizationId => {
                const approval = await approveOrganizationMcpAuthorization(authorization, organizationId, access)
                if (approval.ok) track('org_api_key_created', { from: 'oauth', access, expiry: 'never' })
                return approval
            }}
        />
    )
}
