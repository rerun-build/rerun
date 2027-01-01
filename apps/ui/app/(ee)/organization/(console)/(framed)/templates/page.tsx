import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { TemplatesScreen } from '@/ee/components/organization/templates/TemplatesScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadConsoleTemplates } from '@/ee/services/organization-console-templates.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.templates')
    return { title: t('title') }
}

export default async function TemplatesPage() {
    return <TemplatesScreen initial={await loadConsoleTemplates(await openConsole())} />
}
