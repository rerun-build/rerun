import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ApiScreen } from '@/ee/components/organization/api/ApiScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { listOrganizationApiKeys } from '@/ee/services/organization-api-keys.service'
import { listOrganizationWebhooks } from '@/ee/services/organization-webhooks.service'
import { getAppOrigin } from '@/lib/app-origin'
import { MAX_ACTIVE_KEYS } from '@/lib/mcp/api-keys'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.api')
    return { title: t('title') }
}

export default async function ApiPage() {
    const ctx = await openConsole()
    const [keys, webhooks, origin] = await Promise.all([listOrganizationApiKeys(ctx), listOrganizationWebhooks(ctx), getAppOrigin()])
    return <ApiScreen initialKeys={{ keys }} initialWebhooks={{ webhooks }} maxKeys={MAX_ACTIVE_KEYS} origin={origin} />
}
