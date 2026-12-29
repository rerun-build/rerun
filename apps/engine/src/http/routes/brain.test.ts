import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-brain-routes-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { strFromU8, unzipSync } = await import('fflate')
const { createServer } = await import('../server.js')
const { insertProposal, proposalFingerprint } = await import('../../brain/proposals.js')

const app = createServer()

const json = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

async function proposal(content: string) {
    return insertProposal({
        agentId: 'agent-1',
        agentName: 'Sales',
        sessionId: 's',
        slug: 'pricing',
        mode: 'edit',
        title: 'Pricing',
        headline: 'Starter costs more',
        highlights: [{ label: 'Starter', before: '49', after: content }],
        type: 'offering',
        content,
        reason: 'New price',
        sources: [],
        baseHash: null,
        tags: [],
        spaceId: null,
        fingerprint: proposalFingerprint({ slug: 'pricing', content }),
    })
}

describe('brain routes', () => {
    it('seeds the brain and lists its pages', async () => {
        const res = await app.request(
            '/brain/seed',
            json('POST', {
                pages: [
                    { slug: 'company', title: 'Company', type: 'company', content: 'Acme sells widgets.' },
                    { slug: 'pricing', title: 'Pricing', type: 'offering', content: 'Starter is 49.', sources: ['site:pricing'] },
                ],
            })
        )
        expect(await res.json()).toEqual({ written: ['company', 'pricing'], skipped: [] })
        const list = (await (await app.request('/brain/pages')).json()) as { pages: { slug: string }[] }
        expect(list.pages.map(p => p.slug)).toEqual(['company', 'pricing'])
    })

    it('rejects a seed page with an invalid slug', async () => {
        const res = await app.request('/brain/seed', json('POST', { pages: [{ slug: 'Bad Slug', title: 'x', type: 'note', content: 'x' }] }))
        expect(res.status).toBe(400)
    })

    it('reads a page with its revisions, and 404s on a missing one', async () => {
        const res = await app.request('/brain/pages/pricing')
        const body = (await res.json()) as { page: { hash: string; sources: string[] }; revisions: { author: string }[] }
        expect(body.page.sources).toEqual(['site:pricing'])
        expect(body.revisions.map(r => r.author)).toEqual(['seed'])
        expect((await app.request('/brain/pages/missing')).status).toBe(404)
    })

    it('writes a human edit against the current hash and answers 409 on a stale one', async () => {
        const { page } = (await (await app.request('/brain/pages/pricing')).json()) as { page: { hash: string } }
        const edit = { title: 'Pricing', type: 'offering', content: 'Starter is 59.', sources: [], author: 'user:1' }
        const ok = await app.request('/brain/pages/pricing', json('PUT', { ...edit, baseHash: page.hash }))
        expect(ok.status).toBe(200)
        expect(((await ok.json()) as { page: { updatedBy: string } }).page.updatedBy).toBe('user:1')
        const stale = await app.request('/brain/pages/pricing', json('PUT', { ...edit, content: 'Starter is 69.', baseHash: page.hash }))
        expect(stale.status).toBe(409)
    })

    it('reads an old revision and reverts to it', async () => {
        const { revisions } = (await (await app.request('/brain/pages/pricing')).json()) as { revisions: { id: string; author: string }[] }
        const seeded = revisions.find(r => r.author === 'seed')!
        const read = (await (await app.request(`/brain/pages/pricing/revisions/${seeded.id}`)).json()) as { content: string }
        expect(read.content).toBe('Starter is 49.')
        expect((await app.request('/brain/pages/pricing/revisions/nope')).status).toBe(404)
        const reverted = (await (await app.request(`/brain/pages/pricing/revert/${seeded.id}`, json('POST', { author: 'user:2' }))).json()) as { page: { content: string } }
        expect(reverted.page.content).toBe('Starter is 49.')
    })

    it('reverts against the version the caller saw, and answers 409 once the page moved', async () => {
        const { page, revisions } = (await (await app.request('/brain/pages/pricing')).json()) as { page: { hash: string }; revisions: { id: string; author: string }[] }
        const edited = revisions.find(r => r.author === 'user:1')!
        const ok = await app.request(`/brain/pages/pricing/revert/${edited.id}`, json('POST', { author: 'user:2', expectedHash: page.hash }))
        expect(ok.status).toBe(200)
        expect(((await ok.json()) as { page: { content: string } }).page.content).toBe('Starter is 59.')
        const stale = await app.request(`/brain/pages/pricing/revert/${edited.id}`, json('POST', { author: 'user:2', expectedHash: page.hash }))
        expect(stale.status).toBe(409)
        expect(((await (await app.request('/brain/pages/pricing')).json()) as { page: { content: string } }).page.content).toBe('Starter is 59.')
    })

    it('confirms the sections the seed imported', async () => {
        const read = async () => ((await (await app.request('/brain/pages/company')).json()) as { page: { unconfirmed: string[] } }).page.unconfirmed
        expect(await read()).toEqual(['Overview'])
        const res = await app.request('/brain/pages/company/confirm', json('POST', { headings: null }))
        expect(((await res.json()) as { page: { unconfirmed: string[] } }).page.unconfirmed).toEqual([])
        expect(await read()).toEqual([])
        expect((await app.request('/brain/pages/missing/confirm', json('POST', { headings: null }))).status).toBe(404)
    })

    it('lists, counts, accepts and dismisses proposals', async () => {
        const a = await proposal('Starter is 79.')
        const b = await proposal('Starter is 89.')
        expect(await (await app.request('/brain/proposals/count')).json()).toEqual({ count: 2 })
        const listed = (await (await app.request('/brain/proposals?status=proposed')).json()) as { proposals: { id: string; headline: string | null; highlights: unknown[] }[] }
        expect(listed.proposals.map(p => p.id).sort()).toEqual([a.id, b.id].sort())
        expect(listed.proposals.find(p => p.id === a.id)).toMatchObject({ headline: 'Starter costs more', highlights: [{ label: 'Starter', before: '49', after: 'Starter is 79.' }] })

        const accepted = (await (await app.request(`/brain/proposals/${a.id}/accept`, json('POST', { decidedBy: 'user:1' }))).json()) as { proposal: { status: string } }
        expect(accepted.proposal.status).toBe('accepted')
        const dismissed = (await (await app.request(`/brain/proposals/${b.id}/dismiss`, json('POST', { decidedBy: 'user:1' }))).json()) as { proposal: { status: string } }
        expect(dismissed.proposal.status).toBe('dismissed')

        const all = (await (await app.request('/brain/proposals')).json()) as { proposals: unknown[] }
        expect(all.proposals).toHaveLength(2)
        expect((await app.request('/brain/proposals?status=weird')).status).toBe(400)
    })

    it('deletes a page', async () => {
        expect((await app.request('/brain/pages/company', { method: 'DELETE' })).status).toBe(200)
        expect((await app.request('/brain/pages/company', { method: 'DELETE' })).status).toBe(404)
    })
})

describe('filing routes', () => {
    it('files a page by hand and lists the filed files of the shared folder', async () => {
        await app.request('/brain/pages/filed-page', json('PUT', { title: 'Filed', type: 'note', content: 'Hello.', sources: [], baseHash: null, author: 'user:theo' }))
        const filed = await app.request('/brain/pages/filed-page/meta', json('PATCH', { tags: ['acme'], spaceId: 'box-sales' }))
        expect(filed.status).toBe(200)
        expect((await filed.json()).page).toMatchObject({ tags: ['acme'], spaceId: 'box-sales', createdBy: 'user:theo' })

        const boxes = await app.request('/brain/agent-boxes', json('PUT', { boxes: { 'agent-1': 'box-sales' } }))
        expect(boxes.status).toBe(200)

        const files = await app.request('/brain/files/meta', json('PUT', { paths: ['nowhere.pdf'], tags: ['x'], spaceId: null, author: 'user:theo' }))
        expect(await files.json()).toEqual({ files: [] })
        expect((await app.request('/brain/files/meta', json('PUT', { paths: [] }))).status).toBe(400)
    })
})

describe('search route', () => {
    type Search = { hits: { slug: string; title: string; type: string; passages: { heading: string; content: string }[]; tags: string[]; spaceId: string | null }[]; related: { slug: string }[] }
    const search = async (query: string) => app.request(`/brain/search?${query}`)

    it('finds pages by the words of their content, filed or not, and narrows them by tag and Box', async () => {
        await app.request('/brain/pages/refunds', json('PUT', { title: 'Refunds', type: 'decision', content: '## Policy\n\nRefunds are granted within 30 days, see [[support-desk]].', sources: [], baseHash: null, author: 'user:theo' }))
        await app.request('/brain/pages/support-desk', json('PUT', { title: 'Support desk', type: 'team', content: 'The support desk answers refunds questions in French and English.', sources: [], baseHash: null, author: 'user:theo' }))
        await app.request('/brain/pages/refunds/meta', json('PATCH', { tags: ['billing'], spaceId: 'box-support' }))

        const all = (await (await search('q=refunds')).json()) as Search
        expect(all.hits.map(hit => hit.slug).sort()).toEqual(['refunds', 'support-desk'])
        expect(all.hits.find(hit => hit.slug === 'refunds')).toMatchObject({ title: 'Refunds', type: 'decision', tags: ['billing'], spaceId: 'box-support' })
        expect(all.hits.find(hit => hit.slug === 'refunds')?.passages[0].content).toContain('30 days')

        const tagged = (await (await search('q=refunds&tags=Billing,other')).json()) as Search
        expect(tagged.hits.map(hit => hit.slug)).toEqual(['refunds'])
        expect(tagged.related.map(page => page.slug)).toEqual(['support-desk'])

        const boxed = (await (await search('q=refunds&spaceId=box-sales')).json()) as Search
        expect(boxed.hits).toEqual([])

        const one = (await (await search('q=refunds&limit=1')).json()) as Search
        expect(one.hits).toHaveLength(1)
    })

    it('rejects an empty query or a limit out of range', async () => {
        expect((await search('q=')).status).toBe(400)
        expect((await search('q=%20%20')).status).toBe(400)
        expect((await search('q=refunds&limit=11')).status).toBe(400)
    })
})

describe('a page reserved to some readers, over the routes', () => {
    const as = (person: { id: string; all: boolean; boxes: string[] | 'all' }, init: RequestInit = {}) => ({ ...init, headers: { ...(init.headers as Record<string, string> | undefined), 'x-rerun-brain-reader': JSON.stringify(person) } })
    const lea = { id: 'u-lea', all: false, boxes: ['box-hr'] }
    const tom = { id: 'u-tom', all: false, boxes: ['box-sales'] }

    it('answers 404 to whoever may not read it, read or written, and leaves it out of every list', async () => {
        await app.request('/brain/pages/salaries', json('PUT', { title: 'Salaries', type: 'team', content: 'Senior: 55 to 70 k.', sources: [], baseHash: null, author: 'user:lea' }))
        const set = await app.request('/brain/pages/salaries/access', as(lea, json('PUT', { access: { members: [], boxes: ['box-hr'], coworkers: [] } })))
        expect(set.status).toBe(200)
        expect(((await set.json()) as { page: { access: unknown } }).page.access).toEqual({ members: [], boxes: ['box-hr'], coworkers: [] })

        expect((await app.request('/brain/pages/salaries', as(lea))).status).toBe(200)
        expect((await app.request('/brain/pages/salaries', as(tom))).status).toBe(404)
        expect((await app.request('/brain/pages/salaries', as({ id: 'u-mike', all: true, boxes: 'all' }))).status).toBe(200)
        expect((await app.request('/brain/pages/salaries')).status).toBe(200)

        const listed = async (person: typeof tom) => ((await (await app.request('/brain/pages', as(person))).json()) as { pages: { slug: string }[] }).pages.map(page => page.slug)
        expect(await listed(lea)).toContain('salaries')
        expect(await listed(tom)).not.toContain('salaries')
        const found = (await (await app.request('/brain/search?q=senior', as(tom))).json()) as { hits: { slug: string }[] }
        expect(found.hits.map(hit => hit.slug)).not.toContain('salaries')

        expect((await app.request('/brain/pages/salaries', as(tom, json('PUT', { title: 'Mine', type: 'note', content: 'x', sources: [], baseHash: 'some-hash', author: 'user:tom' })))).status).toBe(404)
        expect((await app.request('/brain/pages/salaries/meta', as(tom, json('PATCH', { tags: ['x'] })))).status).toBe(404)
        expect((await app.request('/brain/pages/salaries/access', as(tom, json('PUT', { access: null })))).status).toBe(404)
        expect((await app.request('/brain/pages/salaries', as(tom, { method: 'DELETE' }))).status).toBe(404)
    })

    it('leaves it out of the ZIP of the pages for whoever may not read it', async () => {
        const exported = async (person?: typeof tom) => {
            const res = await app.request('/brain/export', person ? as(person) : {})
            expect(res.status).toBe(200)
            expect(res.headers.get('content-type')).toBe('application/zip')
            return unzipSync(new Uint8Array(await res.arrayBuffer()))
        }
        const forLea = await exported(lea)
        expect(strFromU8(forLea['salaries.md'])).toBe('# Salaries\n\nSenior: 55 to 70 k.\n')
        expect(Object.keys(await exported(tom))).not.toContain('salaries.md')
        expect(Object.keys(await exported(tom))).toContain('pricing.md')
        expect(Object.keys(await exported())).toContain('salaries.md')
    })

    it('takes its slug from whoever creates a page under it, so their app picks another one', async () => {
        const created = await app.request('/brain/pages/salaries', as(tom, json('PUT', { title: 'Salaries', type: 'note', content: 'x', sources: [], baseHash: null, author: 'user:tom' })))
        expect(created.status).toBe(409)
        expect((await app.request('/brain/pages/salaries', as(lea))).status).toBe(200)
    })

    it('counts its proposals only for whoever reads it', async () => {
        const before = async (person: typeof tom) => ((await (await app.request('/brain/proposals/count', as(person))).json()) as { count: number }).count
        const [tomBefore, leaBefore] = [await before(tom), await before(lea)]
        await insertProposal({ agentId: 'agent-1', agentName: 'Payroll', sessionId: 's', slug: 'salaries', mode: 'edit', title: 'Salaries', headline: 'Senior paid more', highlights: [], type: 'team', content: 'Senior: 60 to 75 k.', reason: 'Raise', sources: [], baseHash: null, tags: [], spaceId: null, fingerprint: proposalFingerprint({ slug: 'salaries', content: 'Senior: 60 to 75 k.' }) })
        expect(await before(tom)).toBe(tomBefore)
        expect(await before(lea)).toBe(leaBefore + 1)
    })

    it('refuses a reader it cannot read', async () => {
        expect((await app.request('/brain/pages', { headers: { 'x-rerun-brain-reader': '{nope' } })).status).toBe(400)
    })
})
