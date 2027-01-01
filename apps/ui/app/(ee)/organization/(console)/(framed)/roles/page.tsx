import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { RolesScreen } from '@/ee/components/organization/roles/RolesScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadConsoleRoles } from '@/ee/services/organization-people.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.consoleRoles')
    return { title: t('title') }
}

export default async function RolesPage() {
    return <RolesScreen initial={await loadConsoleRoles(await openConsole())} />
}
