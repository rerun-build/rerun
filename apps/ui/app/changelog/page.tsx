import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { redirect } from 'next/navigation'

import { ClientChangelog } from '@/components/changelog/client/ClientChangelog'
import { brandDocsUrl } from '@/lib/brand/links'
import { requestSite } from '@/lib/brand/request-site'
import { organizationChangelog } from '@/lib/changelog/client-page.server'
import { routes } from '@/lib/routes'
import { landingUrl } from '@/lib/site'

// What is new, as an organization's clients read it, on its own address. Rerun's own address and a
// self-hosted one have Rerun's page.
async function changelogSite() {
    const site = await requestSite()
    if (site.kind !== 'organization') redirect(landingUrl(routes.changelog))
    return site
}

export async function generateMetadata(): Promise<Metadata> {
    const [{ brand }, t] = await Promise.all([changelogSite(), getTranslations('changelog.page')])
    return { title: { absolute: `${t('title')} · ${brand.name}` } }
}

export default async function ChangelogPage() {
    const [{ organizationId, brand }, locale] = await Promise.all([changelogSite(), getLocale()])
    const updates = await organizationChangelog(organizationId, brand, locale)
    return <ClientChangelog updates={updates} basePath={routes.changelog} helpUrl={brandDocsUrl(brand) ?? routes.helpCenter} />
}
