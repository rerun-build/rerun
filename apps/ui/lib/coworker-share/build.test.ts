import type { EngineRewind } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { buildCoworkerShareStats, shareCategoryOf } from './build'
import { cardsOf, jobOf } from './stats'

const engine: EngineRewind = {
    from: '2026-03-01T00:00:00.000Z',
    to: '2026-12-18T00:00:00.000Z',
    agentId: 'scout',
    coworkers: [{ agentId: 'scout', runs: 140, workMs: 214 * 3_600_000, delegatedRuns: 0 }],
    hours: [
        { hour: '2026-03-14T22', runs: 90 },
        { hour: '2026-03-15T08', runs: 50 },
    ],
    longestRun: null,
    apps: [
        { slug: 'intercom', calls: 2140 },
        { slug: 'gmail', calls: 1610 },
        { slug: 'unknown', calls: 900 },
    ],
    pagesRead: 30,
    textChars: 600_000,
    filesWritten: 0,
    memory: null,
    firstRunAt: '2026-03-03T09:00:00.000Z',
}

const services = [
    { slug: 'intercom', name: 'Intercom', icon: '/services/intercom.svg', category: 'support' },
    { slug: 'gmail', name: 'Gmail', icon: '/services/gmail.svg', category: 'productivity' },
]
const agent = { id: 'agent-1', name: 'Rerun CRO/CSM', look: { eyes: 'round', mouth: 'none', color: '#0f52ff' }, createdAt: '2026-03-03T08:00:00.000Z', engineAgentId: 'scout' }
const now = new Date('2026-12-18T12:00:00.000Z')

describe('the numbers of a shared coworker', () => {
    it('reads its hours, runs, words and apps from the engine, hours in the workspace zone', () => {
        const stats = buildCoworkerShareStats({ engine, agent, owner: 'Clément', services, timezone: 'Europe/Paris', link: 'rerun.build/c/k7f3q2', now })
        expect(stats).toMatchObject({ name: 'Rerun CRO/CSM', owner: 'Clément', runs: 140, hours: 214, pagesRead: 30, words: 100_000, days: 290, since: agent.createdAt, link: 'rerun.build/c/k7f3q2' })
        expect(stats.look.color).toBe('#0f52ff')
        expect(stats.apps.map(app => [app.slug, app.category])).toEqual([
            ['intercom', 'support'],
            ['gmail', 'email'],
        ])
        expect(stats.hourly[23]).toBe(90)
        expect(stats.hourly[9]).toBe(50)
        expect(jobOf(stats)).toBe('concierge')
        expect(cardsOf(stats)).toEqual(['portrait', 'work', 'apps', 'hour', 'invite'])
    })

    it('shows a coworker as just starting when an older engine answered for the whole machine', () => {
        const stats = buildCoworkerShareStats({ engine: { ...engine, agentId: undefined }, agent, owner: 'Clément', services, timezone: 'UTC', link: '', now })
        expect(stats.runs).toBe(0)
        expect(stats.apps).toEqual([])
        expect(cardsOf(stats)).toEqual(['portrait', 'start', 'invite'])
        expect(jobOf(stats)).toBe('trial')
    })

    it('wears the look hashed from its id when it was never dressed', () => {
        const stats = buildCoworkerShareStats({ engine: null, agent: { ...agent, look: null }, owner: '', services, timezone: 'UTC', link: '', now })
        expect(stats.look.color).toMatch(/^#/)
    })

    it('files the catalog categories under a line of work, a mailbox apart', () => {
        expect(shareCategoryOf({ slug: 'hubspot', category: 'crm' })).toBe('sales')
        expect(shareCategoryOf({ slug: 'outlook', category: 'productivity' })).toBe('email')
        expect(shareCategoryOf({ slug: 'notion', category: 'productivity' })).toBe('docs')
        expect(shareCategoryOf({ slug: 'x', category: 'other' })).toBeNull()
    })
})
