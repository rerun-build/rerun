import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { AccessScreen } from '@/ee/components/organization/access/AccessScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { listConsoleAccess } from '@/ee/services/organization-access-profiles.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.access')
    return { title: t('title') }
}

export default async function AccessPage() {
    return <AccessScreen initial={await listConsoleAccess(await openConsole())} />
}
