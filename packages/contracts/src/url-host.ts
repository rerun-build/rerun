// The `host` of a URL as the person typed it (port kept, `www.` kept), or null when it does not parse.
// `siteOf` is the one that names a site: lowercased, without `www.`, and safe on React Native.
export function urlHost(url: string | null | undefined): string | null {
    if (!url) return null
    try {
        return new URL(url).host
    } catch {
        return null
    }
}

// Read by hand: React Native's `URL` has no `hostname`. Userinfo and port are set aside, so
// `https://stripe.com@evil.example/` names `evil.example` and nothing else.
const URL_HOST = /^[a-z][a-z\d+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]+)/i

export function siteOf(url: string): string | null {
    const host = url.match(URL_HOST)?.[1]
    return host ? host.toLowerCase().replace(/^www\./, '') : null
}

// Two pages of one site, `www.` or not. Takes parsed URLs: for code that runs on Node, not in the app.
export function sameSite(a: URL, b: URL): boolean {
    return a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '')
}
