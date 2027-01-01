import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { redirect } from 'next/navigation'

import { GettingStartedScreen } from '@/ee/components/organization/getting-started/GettingStartedScreen'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { openConsole } from '@/ee/lib/organizations/console.server'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.gettingStarted')
    return { title: t('title') }
}

const INVITED = /^\d{1,3}$/

// Setting the organization up is for its Admins.
export default async function GettingStartedPage({ searchParams }: { searchParams: Promise<{ welcome?: string | string[]; invited?: string | string[] }> }) {
    const [{ organization, role }, { welcome, invited }] = await Promise.all([openConsole(), searchParams])
    if (role !== 'owner') redirect(CONSOLE_SECTIONS.workspaces!)
    return <GettingStartedScreen organization={{ name: organization.name, iconUrl: organization.icon_url }} welcome={welcome === '1'} invited={typeof invited === 'string' && INVITED.test(invited) ? Number(invited) : 0} />
}
