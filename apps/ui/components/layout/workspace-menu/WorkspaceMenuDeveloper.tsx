'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { KeyIcon, ServerIcon, WebhookIcon } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { SERVERS_ENABLED } from '@rerun/cloud/servers'
import type { WorkspaceFeatures } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

type ApiAccess = { workspaceAdmin: boolean; apiEntitled: boolean; apiPaused: boolean; managed: boolean; needsPlanReason: string }

// A workspace without API access is offered the plan that has it, from the same entry.
function ApiMenuItem({ entry, icon, label, adminOnlyReason, access }: { entry: 'api_keys' | 'webhooks'; icon: ReactNode; label: string; adminOnlyReason: string; access: ApiAccess }) {
    const openBilling = useBillingStore(s => s.openBilling)
    const openWorkspacePanel = useWorkspaceSettingsStore(s => s.openWorkspacePanel)
    const { workspaceAdmin, apiEntitled, apiPaused, managed, needsPlanReason } = access
    return (
        <DisabledWithReason allowed={workspaceAdmin && !apiPaused} reason={workspaceAdmin ? needsPlanReason : adminOnlyReason}>
            <DropdownMenuItem disabled={!workspaceAdmin || apiPaused} onSelect={() => (apiEntitled ? openWorkspacePanel(entry) : openBilling(undefined, entry))} className="w-full gap-2 text-muted-foreground">
                {icon}
                {label}
                {!apiEntitled && !managed && (
                    <Badge size="xs" tone="brand" glow={false} className="ms-auto font-medium">
                        PRO
                    </Badge>
                )}
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}

export function WorkspaceMenuDeveloper({ features, onOpenServers, ...access }: ApiAccess & { features: WorkspaceFeatures; onOpenServers: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    return (
        <>
            {features.apiKeys && <ApiMenuItem entry="api_keys" icon={<KeyIcon className="size-4" />} label={t('apiKeys')} adminOnlyReason={t('adminOnly.apiKeys')} access={access} />}
            {features.webhooks && <ApiMenuItem entry="webhooks" icon={<WebhookIcon className="size-4" />} label={t('webhooks')} adminOnlyReason={t('adminOnly.webhooks')} access={access} />}
            {SERVERS_ENABLED && (
                <DisabledWithReason allowed={access.workspaceAdmin} reason={t('adminOnly.servers')}>
                    <DropdownMenuItem disabled={!access.workspaceAdmin} onSelect={onOpenServers} className="gap-2 text-muted-foreground">
                        <ServerIcon className="size-4" />
                        {t('servers')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
        </>
    )
}
