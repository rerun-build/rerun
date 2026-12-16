import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'

import { AppsScreen } from '@/ee/components/organization/AppsScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadOrganizationApps } from '@/ee/services/organization-apps.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.apps')
    return { title: t('title') }
}

// The pack is sold to the owners; once bought, the whole team follows its apps.
export default async function AppsPage({ searchParams }: { searchParams: Promise<{ apps?: string }> }) {
    const ctx = await openConsole()
    if (ctx.role !== 'owner' && !ctx.organization.apps_pack) notFound()
    const [apps, { apps: returned }] = await Promise.all([loadOrganizationApps(ctx), searchParams])
    return <AppsScreen initial={{ apps }} paid={returned === 'success'} />
}
