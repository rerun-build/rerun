// Whether a site lets the app show it in a frame, read from the headers of its page. A browser obeys
// `frame-ancestors` when the policy has it and ignores `X-Frame-Options` then; every policy sent is
// enforced, so a single one that refuses is enough.
export function framingAllowed(headers: Headers, appOrigin: string): boolean {
    const policies = (headers.get('content-security-policy') ?? '').split(',')
    const ancestors = policies.map(frameAncestorsOf).filter((sources): sources is string[] => sources !== null)
    if (ancestors.length > 0) return ancestors.every(sources => sourcesAllow(sources, appOrigin))
    const frameOptions = headers.get('x-frame-options')?.trim().toLowerCase()
    return !frameOptions || !/^(deny|sameorigin|allow-from)/.test(frameOptions)
}

function frameAncestorsOf(policy: string): string[] | null {
    for (const directive of policy.split(';')) {
        const [name, ...sources] = directive.trim().split(/\s+/)
        if (name?.toLowerCase() === 'frame-ancestors') return sources.map(source => source.toLowerCase())
    }
    return null
}

function sourcesAllow(sources: string[], appOrigin: string): boolean {
    const app = new URL(appOrigin)
    return sources.some(source => {
        if (source === '*') return true
        if (source.startsWith("'")) return false
        if (/^[a-z][a-z0-9+.-]*:$/.test(source)) return source === app.protocol
        const match = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/.exec(source)
        if (!match) return false
        const [, scheme, wildcard, host, port] = match
        if (scheme && `${scheme}:` !== app.protocol) return false
        if (port && port !== '*' && port !== (app.port || (app.protocol === 'https:' ? '443' : '80'))) return false
        return wildcard ? app.hostname.endsWith(`.${host}`) : app.hostname === host
    })
}
