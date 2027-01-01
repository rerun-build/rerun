import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ModelsScreen } from '@/ee/components/organization/models/ModelsScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadAiModelsPage } from '@/ee/services/organization-ai-profiles.service'
import { listOpenRouterModels } from '@/ee/services/openrouter-catalog.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.models')
    return { title: t('title') }
}

export default async function ModelsPage() {
    const [initial, openRouterModels] = await Promise.all([openConsole().then(loadAiModelsPage), listOpenRouterModels()])
    return <ModelsScreen initial={initial} openRouterModels={openRouterModels} />
}
