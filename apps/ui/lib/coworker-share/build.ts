import { parseCoworkerLook, type EngineRewind } from '@rerun/contracts'
import { hashedBuddyLook } from '@rerun/ui/iso-grid/buddy-look'

import { CHARS_PER_WORD, localHours, type RewindService } from '@/lib/rewind/build'

import type { CoworkerShareApp, CoworkerShareAppCategory, CoworkerShareStats } from './stats'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

// The catalog's categories, read as the line of work they say most about. The apps the catalog files
// under productivity are mostly mail and documents: the mailboxes are told apart by their slug.
const CATEGORY_OF: Record<string, CoworkerShareAppCategory> = {
    support: 'support',
    helpdesk: 'support',
    crm: 'sales',
    sales: 'sales',
    marketing: 'social',
    social: 'social',
    seo: 'social',
    communication: 'email',
    email: 'email',
    payments: 'finance',
    finance: 'finance',
    accounting: 'finance',
    ecommerce: 'finance',
    dev: 'dev',
    analytics: 'data',
    data: 'data',
    database: 'data',
    productivity: 'docs',
    docs: 'docs',
}
const MAILBOXES = new Set(['gmail', 'outlook', 'microsoft-outlook', 'fastmail', 'superhuman', 'resend', 'mailchimp'])

export function shareCategoryOf(service: Pick<RewindService, 'slug' | 'category'>): CoworkerShareAppCategory | null {
    if (MAILBOXES.has(service.slug)) return 'email'
    return service.category ? (CATEGORY_OF[service.category] ?? null) : null
}

export type ShareAgent = { id: string; name: string; look: unknown; createdAt: string; engineAgentId: string | null }

// One coworker's numbers since it arrived, as its cards tell them. The engine's answer only counts
// when it was read for that coworker alone: an engine older than the filter answers for the whole
// machine, and its coworker then shows as just starting.
export function buildCoworkerShareStats(input: { engine: EngineRewind | null; agent: ShareAgent; owner: string; services: RewindService[]; timezone: string; link: string; now?: Date }): CoworkerShareStats {
    const { agent, timezone } = input
    const engine = input.engine && input.engine.agentId !== undefined && input.engine.agentId === agent.engineAgentId ? input.engine : null
    const now = input.now ?? new Date()
    const services = new Map(input.services.map(service => [service.slug, service]))
    const apps: CoworkerShareApp[] = (engine?.apps ?? []).flatMap(app => {
        const service = services.get(app.slug)
        const category = service ? shareCategoryOf(service) : null
        return service?.icon && category ? [{ slug: app.slug, name: service.name, logo: service.icon, calls: app.calls, category }] : []
    })
    return {
        agentId: agent.id,
        name: agent.name,
        look: { ...hashedBuddyLook(agent.id), ...(parseCoworkerLook(agent.look) ?? {}) },
        owner: input.owner,
        since: agent.createdAt,
        days: Math.max(0, Math.floor((now.getTime() - new Date(agent.createdAt).getTime()) / DAY_MS)),
        runs: engine?.coworkers.reduce((sum, coworker) => sum + coworker.runs, 0) ?? 0,
        hours: Math.round((engine?.coworkers.reduce((sum, coworker) => sum + coworker.workMs, 0) ?? 0) / HOUR_MS),
        pagesRead: engine?.pagesRead ?? 0,
        words: Math.round((engine?.textChars ?? 0) / CHARS_PER_WORD),
        apps: apps.sort((a, b) => b.calls - a.calls),
        hourly: engine ? localHours(engine.hours, timezone).hourly : Array.from({ length: 24 }, () => 0),
        link: input.link,
    }
}
