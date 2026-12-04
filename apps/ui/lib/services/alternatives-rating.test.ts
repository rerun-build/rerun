import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'
import { rateNewServices, rateServices } from './alternatives-rating'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))

const service = (slug: string, name: string) => ({ slug, name, category: 'marketing', summary: `${name} summary`, manifest: { description: `${name} description` }, enabled: true })

const CATALOG = [service('ahrefs', 'Ahrefs'), service('semrush', 'Semrush'), service('slack', 'Slack'), service('rankscope', 'Rankscope')]

// Jev's probability that `candidate` does the job of `state`, by name. Directed on purpose.
const SAME_JOB: Record<string, number> = {
    'Semrush>Rankscope': 0.9,
    'Rankscope>Semrush': 0.8,
    'Ahrefs>Rankscope': 0.4,
    'Rankscope>Ahrefs': 0.2,
    'Semrush>Ahrefs': 0.85,
    'Ahrefs>Semrush': 0.85,
    // Ruled out by hand in the admin: the computed note never reaches the table.
    'Slack>Rankscope': 0.6,
}

type Question = { instructions: { candidate: { name: string } } }

let db: FakeSupabase
let requests: { state: string; candidates: string[] }[]

function jev() {
    return vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { state: { name: string }; questions: Record<string, Question> }
        requests.push({ state: body.state.name, candidates: Object.values(body.questions).map(question => question.instructions.candidate.name) })
        const answers = Object.fromEntries(
            Object.entries(body.questions).map(([slug, question]) => {
                const sameJob = SAME_JOB[`${body.state.name}>${question.instructions.candidate.name}`] ?? 0.01
                return [slug, { type: 'score', score: sameJob, probabilities: { '0': 1 - sameJob, '1': 0, '2': sameJob }, confidence: 0.7 }]
            }),
        )
        return new Response(JSON.stringify({ answers, usage: { input_tokens: 100, cost: 0.001 } }))
    })
}

function rowsWritten() {
    return db
        .writes('service_alternatives')
        .filter(write => write.method === 'insert')
        .flatMap(write => write.payload as { service_slug: string; alternative_slug: string; probability: number; model: string }[])
        .map(row => `${row.service_slug}>${row.alternative_slug} ${row.probability}`)
}

function deletes() {
    return db
        .writes('service_alternatives')
        .filter(write => write.method === 'delete')
        .map(write => write.filters.map(filter => `${filter.method}(${filter.args.join(',')})`).join(' '))
}

beforeEach(() => {
    requests = []
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key')
    vi.stubGlobal('fetch', jev())
    db = fakeSupabase(
        tableResolver({
            services: CATALOG,
            service_alternatives: [{ service_slug: 'slack', alternative_slug: 'rankscope', model: 'manual', probability: 1, confidence: 1 }],
        }),
    )
    vi.mocked(createServiceRoleClient).mockReturnValue(db.client)
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('rating a service added to the catalogue', () => {
    it('rates it against every other service, and every other service against it only', async () => {
        await rateNewServices(['rankscope'], { write: false })

        expect(requests).toContainEqual({ state: 'Rankscope', candidates: ['Ahrefs', 'Semrush', 'Slack'] })
        for (const state of ['Ahrefs', 'Semrush', 'Slack']) expect(requests).toContainEqual({ state, candidates: ['Rankscope'] })
        expect(requests).toHaveLength(4)
    })

    it('stores both directions above the floor, each with its own probability', async () => {
        const rating = await rateNewServices(['rankscope'], { write: true })

        expect(rowsWritten().sort()).toEqual(['ahrefs>rankscope 0.4', 'rankscope>semrush 0.8', 'semrush>rankscope 0.9'])
        expect(rating.outgoing[0].alternatives.map(candidate => candidate.slug)).toEqual(['semrush'])
        expect(rating.cost).toBeCloseTo(0.004)
    })

    it('replaces only the computed rows of the added service, never a pair set by hand', async () => {
        await rateNewServices(['rankscope'], { write: true })

        expect(deletes()).toEqual(['in(alternative_slug,rankscope) neq(model,manual)', 'eq(service_slug,rankscope) neq(model,manual)'])
        expect(rowsWritten().some(row => row.startsWith('slack>rankscope'))).toBe(false)
    })

    it('writes nothing in a dry run', async () => {
        await rateNewServices(['rankscope'], { write: false })

        expect(db.writes('service_alternatives')).toEqual([])
    })

    it('refuses a slug that is not an enabled service, before asking Jev', async () => {
        await expect(rateNewServices(['nope'], { write: true })).rejects.toThrow('nope')
        expect(requests).toEqual([])
    })

    it('fails loudly without an OpenRouter key', async () => {
        vi.stubEnv('OPENROUTER_API_KEY', '')

        await expect(rateNewServices(['rankscope'], { write: true })).rejects.toThrow('OPENROUTER_API_KEY')
    })

    it('writes nothing when one rating fails', async () => {
        vi.mocked(fetch).mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as { state: { name: string } }
            if (body.state.name === 'Slack') return new Response('bad request', { status: 400 })
            return jev()(String(_url), init as RequestInit)
        })

        await expect(rateNewServices(['rankscope'], { write: true })).rejects.toThrow('Jev 400')
        expect(db.writes('service_alternatives')).toEqual([])
    })
})

describe('rating the whole catalogue', () => {
    it('rates every service against all the others and replaces its outgoing rows', async () => {
        const reports = await rateServices([], { write: true })

        expect(reports.map(report => report.slug)).toEqual(['ahrefs', 'rankscope', 'semrush', 'slack'])
        expect(requests).toHaveLength(4)
        expect(rowsWritten().sort()).toEqual(['ahrefs>rankscope 0.4', 'ahrefs>semrush 0.85', 'rankscope>semrush 0.8', 'semrush>ahrefs 0.85', 'semrush>rankscope 0.9'])
        expect(deletes()).toHaveLength(4)
    })
})
