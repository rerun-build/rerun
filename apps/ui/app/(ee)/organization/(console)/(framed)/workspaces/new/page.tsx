import { listWorkspaceRegions } from '@rerun/cloud/engines'
import { readCheckoutProof } from '@rerun/cloud/testimonials.server'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { NewClientScreen } from '@/ee/components/organization/newclient/NewClientScreen'
import { isPlanNotStarted } from '@/ee/lib/billing/white-label'
import { CONSOLE_CHECKOUT_PARAM } from '@/ee/lib/organizations/console-routes'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { readWaitingClient } from '@/ee/services/organization-activation.service'
import { loadOrganizationAiData } from '@/ee/services/organization-ai-data.service'
import { loadAiModelsPage } from '@/ee/services/organization-ai-profiles.service'
import { listOpenRouterModels } from '@/ee/services/openrouter-catalog.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.newClient')
    return { title: t('title') }
}

const NO_PROOF = { reviews: [], sites: [] }

export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ [CONSOLE_CHECKOUT_PARAM]?: string | string[] }> }) {
    const ctx = await openConsole()
    const [{ [CONSOLE_CHECKOUT_PARAM]: checkout }, regions, aiData, models, openRouterModels, waiting, proof] = await Promise.all([
        searchParams,
        listWorkspaceRegions(),
        loadOrganizationAiData(ctx),
        loadAiModelsPage(ctx),
        listOpenRouterModels(),
        readWaitingClient(ctx.supabase, ctx.organization.id),
        isPlanNotStarted(ctx.organization) ? readCheckoutProof() : NO_PROOF,
    ])
    return <NewClientScreen waiting={waiting} regions={regions} aiData={{ region: aiData.region, helpers: aiData.helpers }} models={models} openRouterModels={openRouterModels} proof={proof} returnedFrom={typeof checkout === 'string' ? checkout : null} />
}
