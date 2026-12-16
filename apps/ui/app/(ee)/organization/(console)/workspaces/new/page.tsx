import { listWorkspaceRegions } from '@rerun/cloud/engines'
import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'

import { NewWorkspaceScreen } from '@/ee/components/organization/NewWorkspaceScreen'
import { renderInvitationPreview } from '@/ee/lib/organizations/invitation-preview.server'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { brandOfOrganization } from '@/ee/services/organization-brand.service'
import { pickableTemplates } from '@/ee/services/organization-templates.service'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.create')
    return { title: t('title') }
}

export default async function NewWorkspacePage() {
    const ctx = await openConsole()
    const [brand, templates, regions] = await Promise.all([brandOfOrganization(ctx.supabase, ctx.organization), pickableTemplates(ctx), listWorkspaceRegions()])
    return <NewWorkspaceScreen email={await renderInvitationPreview(brand, await getLocale())} templates={templates} regions={regions} />
}
