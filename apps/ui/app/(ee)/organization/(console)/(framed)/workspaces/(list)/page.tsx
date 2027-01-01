import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import type { FirstClientState } from '@/ee/components/organization/workspaces/FirstClient'
import { WorkspacesScreen } from '@/ee/components/organization/workspaces/WorkspacesScreen'
import { isPlanNotStarted } from '@/ee/lib/billing/white-label'
import { openConsole, openConsoleOverview } from '@/ee/lib/organizations/console.server'
import { readWaitingClient } from '@/ee/services/organization-activation.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.workspaces')
    return { title: t('title') }
}

// `already`: sent back by the sign-up, which opens no second organization.
export default async function WorkspacesPage({ searchParams }: { searchParams: Promise<{ already?: string }> }) {
    const [{ supabase, organization }, { workspaces }, { already }] = await Promise.all([openConsole(), openConsoleOverview(), searchParams])
    const waiting = workspaces.length === 0 ? await readWaitingClient(supabase, organization.id) : null
    const first: FirstClientState = { planNotStarted: isPlanNotStarted(organization), waiting: waiting && { name: waiting.client.name, iconUrl: waiting.client.iconUrl, trialRefused: waiting.trialRefused } }
    return <WorkspacesScreen first={first} alreadyRuns={already ? organization.name : null} />
}
