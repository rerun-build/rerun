'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { NewOrganizationApiKey, OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import type { OrganizationWebhook } from '@/ee/services/organization-webhooks.service'
import { ExternalLinkIcon } from '@/lib/icons'
import { docsUrl } from '@/lib/site'

import { ConsolePage } from '../page/ConsolePage'
import type { WriteBlock } from '../types'
import { ConnectCard, type Connection } from './ConnectCard'
import { CreateKeyDialog, type CreateApiKey } from './CreateKeyDialog'
import type { CreateWebhook } from './CreateWebhookDialog'
import { KeysSection } from './KeysSection'
import { WebhooksSection } from './WebhooksSection'

// Where on the page a key was created from.
export type KeyFrom = 'keys_section' | 'your_code_tab' | 'prompt'

type ApiViewProps = {
    connection: Connection
    keys: OrganizationApiKeyEntry[]
    maxKeys: number
    webhooks: OrganizationWebhook[]
    adminName: string | null
    block: WriteBlock | null
    revokeBlock: WriteBlock | null
    onCreateKey: (input: NewOrganizationApiKey, from: Exclude<KeyFrom, 'prompt'>) => ReturnType<CreateApiKey>
    onCreatePromptKey: () => ReturnType<CreateApiKey>
    onRevokeKey: (key: OrganizationApiKeyEntry) => void
    onCreateWebhook: CreateWebhook
    onDeleteWebhook: (webhook: OrganizationWebhook) => void
}

export function ApiView({ connection, keys, maxKeys, webhooks, adminName, block, revokeBlock, onCreateKey, onCreatePromptKey, onRevokeKey, onCreateWebhook, onDeleteWebhook }: ApiViewProps) {
    const t = useTranslations('organization.api')
    const [creating, setCreating] = useState(false)
    return (
        <ConsolePage title={t('title')} lead={t('lead')} aside={<Connected keys={keys} />}>
            <ConnectCard connection={connection} keys={keys} adminName={adminName} block={block} onCreateCodeKey={input => onCreateKey(input, 'your_code_tab')} onCreatePromptKey={onCreatePromptKey} />
            <KeysSection keys={keys} maxKeys={maxKeys} adminName={adminName} block={block} revokeBlock={revokeBlock} onCreate={() => setCreating(true)} onRevoke={onRevokeKey} />
            <WebhooksSection webhooks={webhooks} brandName={connection.brandName} block={block} onCreate={onCreateWebhook} onDelete={onDeleteWebhook} />
            <CreateKeyDialog open={creating} onOpenChange={setCreating} mcpUrl={connection.mcpUrl} serverName={connection.serverName} onCreate={input => onCreateKey(input, 'keys_section')} />
        </ConsolePage>
    )
}

function Connected({ keys }: { keys: OrganizationApiKeyEntry[] }) {
    const t = useTranslations('organization.api')
    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className="me-2 text-sm text-muted-foreground tabular-nums">{t('summary', { apps: keys.filter(key => key.origin === 'mcp').length, total: keys.length })}</span>
            <Button variant="ghost" asChild className="text-muted-foreground max-sm:-ms-3">
                <a href={docsUrl('/api/organization')} target="_blank" rel="noopener noreferrer">
                    {t('reference')}
                    <ExternalLinkIcon />
                </a>
            </Button>
        </div>
    )
}
