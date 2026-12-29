import { routes } from '@/lib/routes'
import { docsUrl, landingUrl } from '@/lib/site'
import { isWhiteLabel, type Brand } from '@rerun/contracts'

// The help center the app serves on an organization's address.
export function helpCenterUrl(brand: Brand): string | null {
    return brand.appUrl ? `${brand.appUrl}${routes.helpCenter}` : null
}

// Every update: Rerun's own page, or the one the app serves on an organization's address.
export function brandChangelogUrl(brand: Brand): string | null {
    if (!isWhiteLabel(brand)) return landingUrl(routes.changelog)
    return brand.appUrl ? `${brand.appUrl}${routes.changelog}` : null
}

// An organization's own help center, unless it links one of its own.
export function brandDocsUrl(brand: Brand): string | null {
    if (!isWhiteLabel(brand)) return docsUrl()
    return brand.links.docs ?? helpCenterUrl(brand)
}

// Both or neither: the sentence that links them names the two.
export function brandTerms(brand: Brand): { terms: string; privacy: string } | null {
    if (!isWhiteLabel(brand)) return { terms: landingUrl('/terms'), privacy: landingUrl('/privacy') }
    const { terms, privacy } = brand.links
    return terms && privacy ? { terms, privacy } : null
}
