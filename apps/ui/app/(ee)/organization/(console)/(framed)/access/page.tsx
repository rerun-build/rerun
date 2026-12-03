import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { AccessScreen } from '@/ee/components/organization/AccessScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadOrganizationDefaults } from '@/ee/services/organization-workspace-access.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.access')
    return { title: t('title') }
}

export default async function AccessPage() {
    return <AccessScreen initial={{ settings: await loadOrganizationDefaults(await openConsole()) }} />
}
