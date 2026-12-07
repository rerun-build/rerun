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
