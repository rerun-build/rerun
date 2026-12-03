import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ApiScreen } from '@/ee/components/organization/ApiScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { listOrganizationApiKeys } from '@/ee/services/organization-api-keys.service'
import { getAppOrigin } from '@/lib/app-origin'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.api')
    return { title: t('title') }
}

export default async function ApiPage() {
    const [keys, origin] = await Promise.all([openConsole().then(listOrganizationApiKeys), getAppOrigin()])
    return <ApiScreen initial={{ keys }} origin={origin} />
}
