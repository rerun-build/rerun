'use server'

import { searchHelp, type HelpSearchHit } from '@/lib/brand/help-center'
import { organizationHelpCenter } from '@/lib/brand/help-center.server'
import { requestSite } from '@/lib/brand/request-site'
import { routes } from '@/lib/routes'

const QUERY_CHARS = 200

// Anyone may ask: it reads only what the organization's help center already shows.
export async function searchHelpCenter(query: string): Promise<HelpSearchHit[]> {
    const site = await requestSite()
    if (site.kind !== 'organization' || typeof query !== 'string') return []
    const content = await organizationHelpCenter(site.organizationId, site.brand)
    return searchHelp(content, query.slice(0, QUERY_CHARS), routes.helpCenter)
}
