import { LANDING_ORIGIN } from '@/lib/site'

const ITSELF = "frame-ancestors 'self'"

// RERUN_FRAME_ANCESTORS lets a self-hosted install name the portals that show its app in a frame. An entry
// that is not an http(s) origin never reaches the policy.
function namedAncestors(list = process.env.RERUN_FRAME_ANCESTORS): string[] {
    const origins = (list ?? '').split(/[\s,]+/).filter(entry => URL.canParse(entry)).map(entry => new URL(entry))
    return origins.filter(url => url.protocol === 'https:' || url.protocol === 'http:').map(url => url.origin)
}

// An organization's app is framed by itself alone: its address is the only sign of whose it is.
export function appFramePolicy(site: 'rerun' | 'organization'): string {
    return site === 'organization' ? ITSELF : [ITSELF, ...namedAncestors()].join(' ')
}

// The public demos, framed by rerun.build, and outside production by any local port the site is developed on.
export function demoFramePolicy(): string {
    return [ITSELF, LANDING_ORIGIN, ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:*'])].join(' ')
}
