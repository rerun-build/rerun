import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ThemeScreen } from '@/ee/components/organization/theme/ThemeScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { googleFontCatalog, loadOrganizationTheme } from '@/ee/services/organization-theme.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.theme')
    return { title: t('title') }
}

export default async function ThemePage() {
    const [ctx, fontCatalog] = await Promise.all([openConsole(), googleFontCatalog()])
    return <ThemeScreen saved={loadOrganizationTheme(ctx)} fontCatalog={fontCatalog} />
}
