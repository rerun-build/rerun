import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'

import { ExpertScreen } from '@/ee/components/organization/expert/ExpertScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { loadOrganizationExpert } from '@/ee/services/organization-expert.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.expert')
    return { title: t('title') }
}

// How the agency shows itself to Rerun's users is for its Admins to say.
export default async function ExpertPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
    const ctx = await openConsole()
    if (ctx.role !== 'owner') notFound()
    const [expert, { from }] = await Promise.all([loadOrganizationExpert(ctx), searchParams])
    return <ExpertScreen initial={{ expert }} from={typeof from === 'string' ? from.slice(0, 40) : undefined} />
}
