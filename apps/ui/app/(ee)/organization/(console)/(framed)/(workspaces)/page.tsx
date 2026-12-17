import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { WorkspacesScreen } from '@/ee/components/organization/WorkspacesScreen'
import { openConsoleOverview, openConsoleSetup } from '@/ee/lib/organizations/console.server'
import { getAppOrigin } from '@/lib/app-origin'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.workspaces')
    return { title: t('title') }
}

export default async function WorkspacesPage() {
    const [{ workspaces }, origin] = await Promise.all([openConsoleOverview(), getAppOrigin()])
    return <WorkspacesScreen setup={workspaces.length === 0 ? await openConsoleSetup() : null} origin={origin} />
}
