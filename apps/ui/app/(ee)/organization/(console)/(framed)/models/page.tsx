import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ModelsScreen } from '@/ee/components/organization/ModelsScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { listOpenRouterModels, loadOrganizationModels } from '@/ee/services/organization-models.service'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.models')
    return { title: t('title') }
}

export default async function ModelsPage() {
    const [models, openRouterModels] = await Promise.all([openConsole().then(loadOrganizationModels), listOpenRouterModels()])
    return <ModelsScreen initial={{ models }} rerunModels={RERUN_UPSTREAM_MODELS} openRouterModels={openRouterModels} />
}
