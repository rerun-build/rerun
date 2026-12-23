import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { notFound, redirect } from 'next/navigation'

import { HelpCenter } from '@/components/help-center/HelpCenter'
import { findHelpArticle, helpCenterIndex } from '@/lib/brand/help-center'
import { organizationHelpCenter } from '@/lib/brand/help-center.server'
import { requestSite } from '@/lib/brand/request-site'
import { routes } from '@/lib/routes'
import { docsUrl } from '@/lib/site'

import { searchHelpCenter } from '../actions'

type Props = { params: Promise<{ slug?: string[] }> }

// The help center an organization gives its clients, on its own address: Rerun's documentation as
// they read it, always the current one. Rerun's own address and a self-hosted one have the docs site.
async function helpPage(params: Props['params']) {
    const site = await requestSite()
    if (site.kind !== 'organization') redirect(docsUrl())
    const content = await organizationHelpCenter(site.organizationId, site.brand)
    const slug = (await params).slug?.join('/') ?? null
    const found = slug ? findHelpArticle(content, slug, routes.helpCenter) : null
    if (slug && !found) notFound()
    return { brand: site.brand, content, found }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const [{ brand, found }, t] = await Promise.all([helpPage(params), getTranslations('publicPages.helpCenter')])
    return { title: { absolute: `${found ? found.article.title : t('title')} · ${brand.name}` }, description: found?.article.description }
}

export default async function HelpPage({ params }: Props) {
    const { content, found } = await helpPage(params)
    return <HelpCenter index={helpCenterIndex(content)} found={found} basePath={routes.helpCenter} search={searchHelpCenter} />
}
