// What a profile holds beyond the columns every expert has: its links, its projects, its video. No React
// here: server actions, the landing's queries and the tests read a stored value through it.
import { youtubeVideoId } from '@rerun/contracts'

export const EXPERT_PROFILE_LIMITS = {
    name: 80,
    headline: 90,
    location: 80,
    bio: 4000,
    links: 8,
    link: 500,
    projects: 12,
    projectTitle: 80,
    projectLine: 140,
} as const

export type ExpertLinkKind = 'youtube' | 'linkedin' | 'x' | 'instagram' | 'tiktok' | 'github' | 'facebook' | 'booking' | 'website'
export type ExpertLink = { href: string; kind: ExpertLinkKind; host: string }

export type ExpertProject = { id: string; imageUrl: string; title: string; line: string }

const LINK_HOSTS: Record<string, ExpertLinkKind> = {
    'youtube.com': 'youtube',
    'youtu.be': 'youtube',
    'linkedin.com': 'linkedin',
    'x.com': 'x',
    'twitter.com': 'x',
    'instagram.com': 'instagram',
    'tiktok.com': 'tiktok',
    'github.com': 'github',
    'facebook.com': 'facebook',
    'calendly.com': 'booking',
    'cal.com': 'booking',
}

function kindOfHost(host: string): ExpertLinkKind {
    const known = Object.keys(LINK_HOSTS).find(candidate => host === candidate || host.endsWith(`.${candidate}`))
    return known ? LINK_HOSTS[known] : 'website'
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i

function parseWebUrl(raw: string): URL | null {
    const value = raw.trim()
    if (!value || value.length > EXPERT_PROFILE_LIMITS.link) return null
    try {
        const url = new URL(HAS_SCHEME.test(value) ? value : `https://${value}`)
        const isWeb = url.protocol === 'https:' || url.protocol === 'http:'
        // `https://known.com@elsewhere.com` reads as one site and opens another.
        if (!isWeb || url.username || url.password) return null
        return url.hostname.includes('.') && !url.hostname.endsWith('.') ? url : null
    } catch {
        return null
    }
}

// A link is pasted as it is and its platform read from its address.
export function expertLinkOf(raw: string): ExpertLink | null {
    const url = parseWebUrl(raw)
    if (!url || url.href.length > EXPERT_PROFILE_LIMITS.link) return null
    const host = url.hostname.replace(/^www\./, '')
    return { href: url.href, host, kind: kindOfHost(host) }
}

type LegacyLinks = { xUrl: string | null; linkedinUrl: string | null; githubUrl: string | null; websiteUrl: string | null }

// A profile written before the list of links still holds its four addresses.
export function expertLinks({ links, ...legacy }: LegacyLinks & { links: readonly string[] }): ExpertLink[] {
    const raw = links.length > 0 ? links : [legacy.websiteUrl, legacy.linkedinUrl, legacy.xUrl, legacy.githubUrl]
    const seen = new Set<string>()
    return raw.flatMap(value => {
        const link = value ? expertLinkOf(value) : null
        if (!link || seen.has(link.href)) return []
        seen.add(link.href)
        return [link]
    })
}

// The four older columns, for what still reads them (the cards of the list, the structured data).
export function legacyLinkColumns(links: readonly string[]) {
    const parsed = links.map(expertLinkOf)
    const firstOf = (kind: ExpertLinkKind) => parsed.find(link => link?.kind === kind)?.href ?? null
    return { x_url: firstOf('x'), linkedin_url: firstOf('linkedin'), github_url: firstOf('github'), website_url: firstOf('website') }
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'])
const YOUTUBE_ID = /^[\w-]{11}$/

// The one form a video is stored in, whatever was pasted. Null for anything but a YouTube video.
export function expertVideoUrl(raw: string): string | null {
    const url = parseWebUrl(raw)
    if (!url || !YOUTUBE_HOSTS.has(url.hostname)) return null
    const id = url.searchParams.get('v') ?? youtubeVideoId(url.href)
    return id && YOUTUBE_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null
}

function isProject(value: unknown): value is ExpertProject {
    if (typeof value !== 'object' || value === null) return false
    const { id, imageUrl, title, line } = value as Record<string, unknown>
    return typeof id === 'string' && typeof title === 'string' && typeof line === 'string' && typeof imageUrl === 'string' && /^https?:\/\//.test(imageUrl)
}

export function parseExpertProjects(value: unknown): ExpertProject[] {
    if (!Array.isArray(value)) return []
    return value.filter(isProject).slice(0, EXPERT_PROFILE_LIMITS.projects).map(({ id, imageUrl, title, line }) => ({ id, imageUrl, title, line }))
}
