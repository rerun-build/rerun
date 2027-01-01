'use client'

import { track } from '@rerun/analytics/client'
import { ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { createOrganizationWebhookAction, deleteOrganizationWebhookAction } from '@/ee/actions/organization-webhooks.actions'
import { createOrganizationApiKeyAction, revokeOrganizationApiKeyAction } from '@/ee/actions/organization.actions'
import { AGENT_SETUP_KEY } from '@/ee/lib/organizations/agent-setup-key'
import type { NewOrganizationApiKey, OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import type { OrganizationWebhook } from '@/ee/services/organization-webhooks.service'
import { mcpServerName } from '@/lib/mcp/connect'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { ApiView, type KeyFrom } from './ApiView'

type ApiKeys = { keys: OrganizationApiKeyEntry[] }
type Webhooks = { webhooks: OrganizationWebhook[] }

// `origin` is where this page was served, for an organization with no address of its own.
type ApiScreenProps = { initialKeys: ApiKeys; initialWebhooks: Webhooks; maxKeys: number; origin: string }

export function ApiScreen({ initialKeys, initialWebhooks, maxKeys, origin }: ApiScreenProps) {
    const t = useTranslations('organization.api')
    const { brand, role, adminName = null } = useConsole()
    const block = useWriteBlock('owner')
    const keys = useConsoleData<ApiKeys>(initialKeys, async () => ({ ok: true, keys: await readFromHub('organizationApiKeys') }))
    const webhooks = useConsoleData<Webhooks>(initialWebhooks, async () => ({ ok: true, webhooks: await readFromHub('organizationWebhooks') }))
    const keyChange = useConsoleChange(keys.reload)
    const webhookChange = useConsoleChange(webhooks.reload)
    const appUrl = brand.appUrl ?? origin

    const createKey = async (input: NewOrganizationApiKey, from: KeyFrom) => {
        const result = await keyChange.submit(() => createOrganizationApiKeyAction(input, from === 'prompt' ? 'agent_setup' : 'console'))
        if (result.ok) track('org_api_key_created', { from, access: input.access, expiry: input.expiresInDays === null ? 'never' : `${input.expiresInDays}` })
        return result
    }

    const revokeKey = async ({ id, name }: OrganizationApiKeyEntry) => {
        const undo = keys.expect(current => ({ keys: current.keys.filter(key => key.id !== id) }))
        const result = await keyChange.change(() => revokeOrganizationApiKeyAction(id), undo)
        if (!result.ok) return
        track('org_api_key_revoked', {})
        toast.success(t('keys.revoked', { name }))
    }

    const deleteWebhook = async ({ id, name }: OrganizationWebhook) => {
        const undo = webhooks.expect(current => ({ webhooks: current.webhooks.filter(webhook => webhook.id !== id) }))
        const result = await webhookChange.change(() => deleteOrganizationWebhookAction(id), undo)
        if (!result.ok) return
        track('org_api_webhook_deleted', {})
        toast.success(t('developers.deleted', { name }))
    }

    return (
        <ApiView
            connection={{ brandName: brand.name, mcpUrl: `${appUrl}${ORGANIZATION_MCP_PATH}`, restUrl: `${appUrl}${ORGANIZATION_API_BASE}`, serverName: mcpServerName(brand) }}
            keys={keys.data.keys}
            maxKeys={maxKeys}
            webhooks={webhooks.data.webhooks}
            adminName={adminName}
            block={block}
            revokeBlock={role === 'owner' ? null : 'ownerOnly'}
            onCreateKey={createKey}
            onCreatePromptKey={() => createKey(AGENT_SETUP_KEY, 'prompt')}
            onRevokeKey={apiKey => void revokeKey(apiKey)}
            onCreateWebhook={async input => {
                const result = await webhookChange.submit(() => createOrganizationWebhookAction(input))
                if (result.ok) track('org_api_webhook_created', { events: input.events.length })
                return result
            }}
            onDeleteWebhook={webhook => void deleteWebhook(webhook)}
        />
    )
}
