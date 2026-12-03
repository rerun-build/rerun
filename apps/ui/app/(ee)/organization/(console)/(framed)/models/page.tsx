import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ModelsScreen } from '@/ee/components/organization/ModelsScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadOrganizationModels } from '@/ee/services/organization-models.service'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.models')
    return { title: t('title') }
}

export default async function ModelsPage() {
    return <ModelsScreen initial={{ models: await loadOrganizationModels(await openConsole()) }} rerunModels={RERUN_UPSTREAM_MODELS} />
}
