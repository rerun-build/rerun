// The sites a coworker's browser may open (`browserAllowedSites`): each one also opens its subdomains.

// `https://www.Yorby.ai/app?x=1` and `yorby.ai` name the same site: what a person pastes is kept as its host.
export function siteOfInput(input: string): string | null {
    const trimmed = input.trim().toLowerCase()
    if (!trimmed) return null
    try {
        const host = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname.replace(/^www\./, '')
        return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null
    } catch {
        return null
    }
}

// `yorby.ai` opens `yorby.ai` and `app.yorby.ai`, never `evilyorby.ai`. An empty list opens every site.
export function siteAllows(sites: readonly string[], hostname: string): boolean {
    if (sites.length === 0) return true
    const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
    return sites.some(site => host === site || host.endsWith(`.${site}`))
}
