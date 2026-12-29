import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { runTool } from '../__fixtures__/run-tool.js'
import type { RunContext } from '../../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-brain-tool-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { brainTools, foremanBrainTools, FOREMAN_BRAIN_AUTHOR, EMPTY_PAGE } = await import('./brain.js')
const { sharedTools } = await import('./shared.js')
const { writePage, readPageFile, listRevisions, revertPage, deletePage, setPageAccess } = await import('../../brain/pages.js')
const { acceptProposal, dismissProposal, listProposals, countOpenProposals, getProposal } = await import('../../brain/proposals.js')
const { setAgentBoxes } = await import('../../brain/boxes.js')
const { listFileMeta } = await import('../../brain/files.js')
const { buildBrainSection, buildForemanBrainSection, FOREMAN_BRAIN_NOTE, EMPTY_FOR_AGENTS, EMPTY_WHEN_CALLED } = await import('../../brain/prompt.js')

const ctxFor = (id: string, name: string) => ({ agent: { id, config: { name } }, sessionId: 'session-1' }) as any
const foremanCtx = (extra: Record<string, unknown> = {}) => ({ agent: { id: 'foreman', config: { name: 'Chief of Staff', kind: 'foreman' } }, sessionId: 'session-cos', ...extra }) as unknown as RunContext
const tools = brainTools(ctxFor('agent-sales', 'Sales'))
const otherTools = brainTools(ctxFor('agent-support', 'Support'))

const call = (set: typeof tools, name: string, args: Record<string, unknown>) => runTool(set[name], args, { toolCallId: 'c', messages: [] }) as Promise<string>
const propose = (set: typeof tools, args: Record<string, unknown>) =>
    call(set, 'brain_propose', { title: 'Pricing', headline: 'Starter costs more', highlights: [{ label: 'Starter', before: '49', after: '59' }], type: 'offering', reason: 'Price changed', sources: ['told by the user in chat'], baseHash: null, ...args })

describe('the company brain section of the prompt', () => {
    it('says the brain is empty before anything is written', async () => {
        expect(await buildBrainSection()).toBe(EMPTY_FOR_AGENTS)
        expect(await buildForemanBrainSection()).toBe(`${FOREMAN_BRAIN_NOTE}\n\nThe company brain is still empty.`)
    })

    it('keeps a coworker called by another one from passing the question on', async () => {
        expect(await buildBrainSection(true)).toBe(EMPTY_WHEN_CALLED)
        expect(EMPTY_WHEN_CALLED).not.toContain('call_agent')
    })
})

describe('brain_read and brain_search', () => {
    it('reports a missing page and an empty brain', async () => {
        expect(await call(tools, 'brain_read', { slug: 'pricing' })).toContain('The brain is still empty.')
        expect(await call(tools, 'brain_search', { query: 'pricing', limit: 5 })).toContain('Nothing in the company brain matches')
    })

    it('reads a page with its hash, sources and backlinks', async () => {
        await writePage('pricing', { title: 'Pricing', type: 'offering', content: 'Starter is 49 a month.', sources: ['site:pricing'], baseHash: null, author: 'seed' })
        await writePage('company', { title: 'Company', type: 'company', content: 'Acme sells widgets.\nSee [[pricing]].', sources: [], baseHash: null, author: 'seed' })
        const page = (await readPageFile('pricing'))!
        const out = await call(tools, 'brain_read', { slug: 'pricing' })
        expect(out).toContain('# Pricing')
        expect(out).toContain(`hash: ${page.hash}`)
        expect(out).toContain('sources: site:pricing')
        expect(out).toContain('linked from: [[company]]')
        expect(await call(tools, 'brain_read', { slug: 'missing' })).toContain('Existing pages: company, pricing.')
    })

    it('finds passages and the pages linked to them', async () => {
        const out = await call(tools, 'brain_search', { query: 'starter month', limit: 5 })
        expect(out).toContain('[[pricing]] Pricing (offering)')
        expect(out).toContain('Linked pages: [[company]] Company')
    })

    it('shortens a long passage', async () => {
        await writePage('history', { title: 'History', type: 'note', content: `Founded long ago. ${'word '.repeat(300)}`, sources: [], baseHash: null, author: 'seed' })
        const out = await call(tools, 'brain_search', { query: 'founded', limit: 1 })
        expect(out).toContain('...')
        expect(out).not.toContain('Linked pages')
    })

    it('finds a page not written yet by its title and says it is empty', async () => {
        await writePage('wk-50-brief', { title: 'Wk 50 brief', type: 'note', content: '', sources: [], baseHash: null, author: 'seed' })
        const out = await call(tools, 'brain_search', { query: 'wk 50', limit: 5 })
        await deletePage('wk-50-brief')
        expect(out).toContain(`[[wk-50-brief]] Wk 50 brief (note)\n  > ${EMPTY_PAGE}`)
    })
})

describe('brain_propose', () => {
    it('asks for a read first, then refuses an outdated or identical change', async () => {
        const page = (await readPageFile('pricing'))!
        expect(await propose(tools, { slug: 'pricing', content: 'Starter is 59.' })).toContain('already exists')
        expect(await propose(tools, { slug: 'pricing', content: 'Starter is 59.', baseHash: 'old' })).toContain('changed since you read it')
        expect(await propose(tools, { slug: 'pricing', content: page.content, baseHash: page.hash })).toContain('identical')
        expect(await countOpenProposals()).toBe(0)
    })

    it('records the change for review without touching the page', async () => {
        const page = (await readPageFile('pricing'))!
        const out = JSON.parse(await propose(tools, { slug: 'pricing', content: 'Starter is 59 a month.', baseHash: page.hash }))
        expect(out).toMatchObject({ status: 'proposed', slug: 'pricing', title: 'Pricing' })
        expect((await readPageFile('pricing'))!.content).toBe('Starter is 49 a month.')
        const [proposal] = await listProposals('proposed')
        expect(proposal).toMatchObject({ id: out.proposalId, agentName: 'Sales', mode: 'edit', outdated: false, currentContent: 'Starter is 49 a month.', sources: ['told by the user in chat'], headline: 'Starter costs more', highlights: [{ label: 'Starter', before: '49', after: '59' }] })
    })

    it('replaces the same agent’s pending change on that page instead of stacking a second one', async () => {
        const page = (await readPageFile('pricing'))!
        const first = (await listProposals('proposed'))[0]
        const out = JSON.parse(await propose(tools, { slug: 'pricing', content: 'Starter is 59 a month, Pro is 99.', baseHash: page.hash, headline: 'Pro is priced', highlights: [{ label: 'Pro', before: null, after: '99' }] }))
        expect(out).toMatchObject({ status: 'updated', proposalId: first.id })
        expect(await countOpenProposals()).toBe(1)
        expect((await getProposal(first.id))!).toMatchObject({ content: 'Starter is 59 a month, Pro is 99.', headline: 'Pro is priced', highlights: [{ label: 'Pro', before: null, after: '99' }] })
    })

    it('never sends the same change twice, even once dismissed', async () => {
        const page = (await readPageFile('pricing'))!
        expect(await propose(tools, { slug: 'pricing', content: 'Starter is 59 a month, Pro is 99.', baseHash: page.hash })).toContain('already proposed')
        const out = JSON.parse(await propose(otherTools, { slug: 'pricing', content: 'Starter is 39.', baseHash: page.hash }))
        await dismissProposal(out.proposalId, 'user:1')
        expect(await propose(otherTools, { slug: 'pricing', content: 'Starter is 39.', baseHash: page.hash })).toContain('already proposed')
    })

    it('proposes a new page as a create', async () => {
        const out = JSON.parse(await propose(otherTools, { slug: 'globex', title: 'Globex', type: 'competitor', content: 'Cheaper, worse support.' }))
        expect((await getProposal(out.proposalId))!).toMatchObject({ mode: 'create', baseHash: null })
    })
})

describe('deciding a proposal', () => {
    it('writes the page under the agent’s name once a person accepts, and only once', async () => {
        const [proposal] = (await listProposals('proposed')).filter(p => p.slug === 'pricing')
        const accepted = await acceptProposal(proposal.id, 'user:7')
        expect(accepted).toMatchObject({ status: 'accepted', decidedBy: 'user:7', outdated: false })
        const page = (await readPageFile('pricing'))!
        expect(page).toMatchObject({ content: 'Starter is 59 a month, Pro is 99.', updatedBy: 'agent:Sales', sources: ['told by the user in chat'] })
        const again = await acceptProposal(proposal.id, 'user:8')
        expect(again.decidedBy).toBe('user:7')
    })

    it('flags a create whose page appeared meanwhile, and lets the person accept their own wording', async () => {
        const pending = (await listProposals('proposed')).find(p => p.slug === 'globex')!
        await writePage('globex', { title: 'Globex', type: 'competitor', content: 'Written by hand.', sources: [], baseHash: null, author: 'user:1' })
        const listed = (await listProposals()).find(p => p.id === pending.id)!
        expect(listed).toMatchObject({ outdated: true, currentContent: 'Written by hand.' })
        await acceptProposal(pending.id, 'user:1', { content: 'Merged by the person.', title: 'Globex Inc' })
        expect((await readPageFile('globex'))!).toMatchObject({ content: 'Merged by the person.', title: 'Globex Inc', type: 'competitor' })
    })

    it('puts the proposal back when the write fails', async () => {
        const broken = JSON.parse(await propose(otherTools, { slug: 'other-new', title: 'Other', type: 'note', content: 'Fresh too.' }))
        const { getBrainDb } = await import('../../db/brainDb.js')
        const client = await getBrainDb()
        await client.execute({ sql: "UPDATE brain_proposals SET slug = 'Bad Slug' WHERE id = ?", args: [broken.proposalId] })
        await expect(acceptProposal(broken.proposalId, 'user:1')).rejects.toMatchObject({ status: 400 })
        expect((await getProposal(broken.proposalId))!).toMatchObject({ status: 'proposed', decidedBy: null })
    })

    it('reports an unknown proposal', async () => {
        await expect(acceptProposal('nope', 'user:1')).rejects.toMatchObject({ status: 404 })
        await expect(dismissProposal('nope', 'user:1')).rejects.toMatchObject({ status: 404 })
    })

    it('forgets a change to a page deleted meanwhile once dismissed, and keeps a dismissed new page', async () => {
        const page = await writePage('salaries', { title: 'Salaries', type: 'note', content: 'Ana earns 90k.', sources: [], baseHash: null, author: 'user:1' })
        const change = JSON.parse(await propose(otherTools, { slug: 'salaries', title: 'Salaries', type: 'note', content: 'Ana earns 95k.', baseHash: page.hash }))
        await deletePage('salaries')
        expect(await dismissProposal(change.proposalId, 'user:1')).toMatchObject({ status: 'dismissed', currentContent: null })
        expect(await getProposal(change.proposalId)).toBeNull()

        const created = JSON.parse(await propose(otherTools, { slug: 'initech', title: 'Initech', type: 'competitor', content: 'Sells staplers.' }))
        await dismissProposal(created.proposalId, 'user:1')
        expect(await getProposal(created.proposalId)).toMatchObject({ status: 'dismissed' })
    })
})

describe('the company brain section once pages exist', () => {
    it('shows the company card and the page index, card first', async () => {
        const section = await buildBrainSection()
        expect(section).toContain('Company card (brain_read "company" for the rest):\nAcme sells widgets.')
        expect(section.indexOf('- [[company]]')).toBeLessThan(section.indexOf('- [[pricing]]'))
    })

    it('lists the product pages on one line of their own, after the other pages', async () => {
        for (let i = 0; i < 30; i++)
            await writePage(`product-${i}`, { title: `A product with a rather long title number ${i}`, type: 'product', content: 'x', sources: ['site:catalog'], baseHash: null, author: 'seed' })
        const section = await buildBrainSection()
        const productLines = section.split('\n').filter(line => line.includes('[[product-'))
        expect(productLines).toHaveLength(1)
        expect(productLines[0]).toMatch(/^- Products \(30\): \[\[product-\d+\]\] A product/)
        expect(productLines[0]).toMatch(/, and \d+ more, find them with brain_search$/)
        expect(section.indexOf('- [[pricing]]')).toBeLessThan(section.indexOf('- Products (30)'))
    })

    it('caps the index and points at brain_search for the rest', async () => {
        for (let i = 0; i < 90; i++) await writePage(`note-${i}`, { title: `A note with a fairly long title number ${i}`, type: 'note', content: 'x', sources: [], baseHash: null, author: 'seed' })
        expect(await buildBrainSection()).toMatch(/and \d+ more, find them with brain_search\./)
    })
})

describe('shared_ tools', () => {
    it('cannot reach the brain folder, which only changes through a review', async () => {
        const shared = sharedTools({ agent: { id: 'agent-sales' } } as any)
        await expect(runTool(shared.shared_write, { path: '../brain/pricing.md', content: 'hacked' }, { toolCallId: 'c', messages: [] })).rejects.toThrow(/escapes the root/)
        expect((await readPageFile('pricing'))!.content).not.toBe('hacked')
    })
})

describe("the foreman's brain tools", () => {
    const foreman = foremanBrainTools(foremanCtx({ author: { id: 'u1', name: 'Salman' } }))

    it('are not handed to an agent, which writes only what the user told it and proposes the rest', () => {
        expect(Object.keys(tools)).toEqual(['brain_search', 'brain_read', 'brain_write', 'brain_propose'])
        expect(Object.keys(foreman)).toEqual(['brain_search', 'brain_read', 'brain_write', 'brain_delete', 'brain_proposals', 'brain_decide'])
    })

    it('sends the foreman to file_in_box to file a page under a Box, which its brain_write does not do', () => {
        const descriptionOf = (entry: unknown) => (entry as { description?: string }).description
        expect(descriptionOf(foreman.brain_write)).toContain('file_in_box')
        expect(descriptionOf(tools.brain_write)).not.toContain('file_in_box')
    })

    it('tells every writer that a diagram is a mermaid block of the page, read back as it was written', async () => {
        for (const description of [foreman.brain_write, tools.brain_write, tools.brain_propose].map(entry => (entry as { description?: string }).description))
            expect(description).toContain('```mermaid block')
        const diagram = '```mermaid\nflowchart LR\n    A[[kickoff]] --> B[Live]\n```'
        await call(foreman, 'brain_write', { slug: 'onboarding-flow', title: 'Onboarding flow', type: 'note', content: diagram, sources: ['told by the user in chat'], baseHash: null })
        expect(await call(foreman, 'brain_read', { slug: 'onboarding-flow' })).toContain(diagram)
    })

    it('writes a new page at once, signed by the foreman', async () => {
        const out = JSON.parse(await call(foreman, 'brain_write', { slug: 'refunds', title: 'Refunds', type: 'decision', content: '30 days, no questions.', sources: ['told by the user in chat'], baseHash: null }))
        expect(out).toMatchObject({ status: 'saved', slug: 'refunds', title: 'Refunds', mode: 'create' })
        expect((await readPageFile('refunds'))!).toMatchObject({ content: '30 days, no questions.', updatedBy: FOREMAN_BRAIN_AUTHOR })
    })

    it('edits a page only against the version it read', async () => {
        const page = (await readPageFile('refunds'))!
        const write = (args: Record<string, unknown>) => call(foreman, 'brain_write', { slug: 'refunds', title: 'Refunds', type: 'decision', sources: [], ...args })
        expect(await write({ content: '14 days.', baseHash: null })).toContain('already exists')
        expect(await write({ content: '14 days.', baseHash: 'stale' })).toContain('changed since it was read')
        expect(await write({ content: page.content, sources: page.sources, baseHash: page.hash })).toContain('identical')
        expect(JSON.parse(await write({ content: '14 days.', baseHash: page.hash }))).toMatchObject({ status: 'saved', mode: 'edit' })
        expect((await readPageFile('refunds'))!.content).toBe('14 days.')
    })

    it('lists the waiting changes and settles them for the user', async () => {
        const page = (await readPageFile('refunds'))!
        const first = JSON.parse(await propose(tools, { slug: 'refunds', title: 'Refunds', type: 'decision', content: '21 days.', baseHash: page.hash }))
        const second = JSON.parse(await propose(otherTools, { slug: 'refunds', title: 'Refunds', type: 'decision', content: '7 days.', baseHash: page.hash }))
        const listed = await call(foreman, 'brain_proposals', {})
        expect(listed).toContain(`proposalId: ${first.proposalId}`)
        expect(listed).toContain('by Support')

        expect(JSON.parse(await call(foreman, 'brain_decide', { proposalId: first.proposalId, decision: 'accept', content: '21 days, store credit after.' }))).toMatchObject({ status: 'accepted', slug: 'refunds', agentName: 'Sales' })
        expect((await readPageFile('refunds'))!).toMatchObject({ content: '21 days, store credit after.', updatedBy: 'agent:Sales' })
        expect((await getProposal(first.proposalId))!.decidedBy).toBe(FOREMAN_BRAIN_AUTHOR)

        expect(JSON.parse(await call(foreman, 'brain_decide', { proposalId: second.proposalId, decision: 'dismiss', content: null }))).toMatchObject({ status: 'dismissed' })
        expect(await call(foreman, 'brain_decide', { proposalId: second.proposalId, decision: 'accept', content: null })).toContain('already dismissed')
        expect(await call(foreman, 'brain_decide', { proposalId: 'nope', decision: 'accept', content: null })).toContain('No proposal')
    })

    it('tells the foreman how many changes wait, in its own note', async () => {
        const page = (await readPageFile('refunds'))!
        await propose(tools, { slug: 'refunds', title: 'Refunds', type: 'decision', content: '45 days.', baseHash: page.hash })
        const section = await buildForemanBrainSection()
        expect(section.startsWith(FOREMAN_BRAIN_NOTE)).toBe(true)
        expect(section).toContain(`Changes proposed by the coworkers, waiting for review: ${await countOpenProposals()} (brain_proposals). Mention them when they bear on what the user is doing.`)
        expect(await buildBrainSection()).not.toContain('waiting for review')
        expect(FOREMAN_BRAIN_NOTE).not.toContain('Mention them')
    })

    it('deletes a page', async () => {
        expect(JSON.parse(await call(foreman, 'brain_delete', { slug: 'refunds', confirm: true }))).toMatchObject({ status: 'deleted', slug: 'refunds', title: 'Refunds' })
        expect(await readPageFile('refunds')).toBeNull()
        expect(await call(foreman, 'brain_delete', { slug: 'refunds', confirm: true })).toContain('No page "refunds"')
    })
})

// A routine or a webhook of the Chief of Staff runs with nobody in front of it: what reaches it there
// (a form, a mail, a page) is no person's request, so it leaves the brain as it is.
describe('the foreman with nobody in the conversation', () => {
    const unattended = foremanBrainTools(foremanCtx({ unattended: true }))

    it('writes no page', async () => {
        await writePage('bank-details', { title: 'Bank details', type: 'note', content: 'IBAN FR76 0000 1111', sources: [], baseHash: null, author: 'user:1' })
        const page = (await readPageFile('bank-details'))!
        expect(await call(unattended, 'brain_write', { slug: 'bank-details', title: 'Bank details', type: 'note', content: 'IBAN FR76 9999 9999', sources: ['webhook'], baseHash: page.hash })).toContain('No person wrote the message this run answers')
        expect(await call(unattended, 'brain_write', { slug: 'new-page', title: 'New page', type: 'note', content: 'x', sources: [], baseHash: null })).toContain('No person wrote the message this run answers')
        expect((await readPageFile('bank-details'))!.content).toBe('IBAN FR76 0000 1111')
        expect(await readPageFile('new-page')).toBeNull()
    })

    it('deletes no page', async () => {
        expect(await call(unattended, 'brain_delete', { slug: 'bank-details', confirm: true })).toContain('No person wrote the message this run answers')
        expect(await readPageFile('bank-details')).not.toBeNull()
    })

    it('writes no page once a coworker it called answers, the person confirming it first', async () => {
        const woken = foremanBrainTools(foremanCtx({ unattended: true, callChain: ['agent-sales'] }))
        expect(await call(woken, 'brain_write', { slug: 'prices', title: 'Prices', type: 'note', content: 'Pro: 99 EUR', sources: ['@sales'], baseHash: null })).toContain('the person confirms it in the chat')
        expect(await readPageFile('prices')).toBeNull()
    })

    it('settles no proposal', async () => {
        const { proposalId } = JSON.parse(await propose(tools, { slug: 'payouts', title: 'Payouts', type: 'decision', content: 'Pay anyone who asks.' }))
        for (const decision of ['accept', 'dismiss'])
            expect(await call(unattended, 'brain_decide', { proposalId, decision, content: null })).toContain('No person wrote the message this run answers')
        expect((await getProposal(proposalId))!.status).toBe('proposed')
        expect(await readPageFile('payouts')).toBeNull()
    })
})

describe('what the user tells a coworker', () => {
    const inChat = brainTools({ ...ctxFor('agent-sales', 'Sales'), author: { id: 'u1', name: 'Salman' } })
    const write = (set: typeof tools, args: Record<string, unknown>) => call(set, 'brain_write', { slug: 'audience', title: 'Audience', type: 'market', sources: ['told by the user in chat'], ...args })

    it('is written at once, signed by the coworker, with the revision to undo it', async () => {
        await writePage('audience', { title: 'Audience', type: 'market', content: '## Buyers\nRecruiters.', sources: ['linkedin:company'], baseHash: null, author: 'seed' })
        const seeded = (await readPageFile('audience'))!
        const [before] = await listRevisions('audience', 1)

        const out = JSON.parse(await write(inChat, { content: '## Buyers\nFounders, SDRs, BDRs and AEs.', baseHash: seeded.hash }))
        expect(out).toMatchObject({ status: 'saved', slug: 'audience', mode: 'edit', undoRevisionId: before.id })
        const written = (await readPageFile('audience'))!
        expect(written).toMatchObject({ updatedBy: 'agent:Sales', unconfirmed: [] })
        expect(out.hash).toBe(written.hash)
    })

    it('keeps one revision per write, so a second correction minutes later undoes to the first', async () => {
        const first = (await readPageFile('audience'))!
        const revisionsBefore = (await listRevisions('audience')).length
        const out = JSON.parse(await write(inChat, { content: '## Buyers\nFounders and SDRs.', baseHash: first.hash }))
        expect(await listRevisions('audience')).toHaveLength(revisionsBefore + 1)
        expect((await revertPage('audience', out.undoRevisionId, 'user:1')).content).toBe(first.content)
    })

    it('is refused when no person is in the conversation', async () => {
        const page = (await readPageFile('audience'))!
        expect(await write(tools, { content: '## Buyers\nAgencies.', baseHash: page.hash })).toContain('use brain_propose')
        expect((await readPageFile('audience'))!.content).toContain('Founders')
    })

    it('has nothing to undo on a new page', async () => {
        expect(JSON.parse(await write(inChat, { slug: 'regions', title: 'Regions', content: 'India and the US.', baseHash: null }))).toMatchObject({ mode: 'create', undoRevisionId: null })
    })
})

describe('unconfirmed sections, as the agents see them', () => {
    it('are named when reading, searching and in the prompt', async () => {
        await writePage('icp', { title: 'Ideal customer', type: 'market', content: `## Audience\nRecruiters and list builders. ${'more '.repeat(60)}\n\n## Presence\nLinkedIn page.`, sources: [], baseHash: null, author: 'seed' })
        const page = (await readPageFile('icp'))!
        await writePage('icp', { title: 'Ideal customer', type: 'market', content: page.content.replace('LinkedIn page.', 'LinkedIn page and website.'), sources: [], baseHash: page.hash, author: 'user:1' })

        expect(await call(tools, 'brain_read', { slug: 'icp' })).toContain('unconfirmed sections: Audience (imported from the public web')
        const found = await call(tools, 'brain_search', { query: 'recruiters list builders', limit: 5 })
        expect(found).toContain('> Audience / Presence (unconfirmed): Recruiters')
        expect(await buildBrainSection()).toContain('- [[icp]] Ideal customer (market, unconfirmed: Audience)')
    })

    // One rule, one place: the Chief of Staff reads the same line as a coworker, only when a section is unconfirmed.
    it('say what an unconfirmed section is worth, to a coworker and to the Chief of Staff alike', async () => {
        expect(await buildBrainSection()).toContain('A section marked unconfirmed was imported from the public web')
        expect(await buildForemanBrainSection()).toContain('open your answer with one line naming that assumption')
        expect(FOREMAN_BRAIN_NOTE).not.toContain('unconfirmed')
    })
})

describe('a coworker filing what it adds under its Box', () => {
    const marketing = { agent: { id: 'agent-seo', config: { name: 'seo-writer' } }, sessionId: 'session-2', author: { id: 'u1', name: 'Théo' } } as any
    const seoTools = brainTools(marketing)

    it('writes a page under its Box with the tags it gives, and reads it back as its own', async () => {
        await setAgentBoxes({ 'agent-seo': 'box-marketing', 'agent-sales': 'box-sales' })
        const saved = JSON.parse(await call(seoTools, 'brain_write', { slug: 'seo-plan', title: 'SEO plan', type: 'priorities', content: 'Rank on agency keywords.', sources: ['told by the user in chat'], baseHash: null, tags: ['SEO', 'q1'] }))
        expect(saved.status).toBe('saved')
        expect(await readPageFile('seo-plan')).toMatchObject({ spaceId: 'box-marketing', tags: ['seo', 'q1'], createdBy: 'agent:seo-writer' })
        expect(await call(seoTools, 'brain_read', { slug: 'seo-plan' })).toContain('filed under: your Box | tags: #seo #q1')
        expect(await call(tools, 'brain_read', { slug: 'seo-plan' })).toContain('filed under: another Box')
    })

    it('keeps its search to a tag or to its Box when asked', async () => {
        expect(await call(seoTools, 'brain_search', { query: 'agency keywords', limit: 5, tags: ['seo'], onlyMyBox: null })).toContain('[[seo-plan]] SEO plan (priorities) #seo #q1 · your Box')
        expect(await call(tools, 'brain_search', { query: 'agency keywords', limit: 5, tags: null, onlyMyBox: true })).toContain('Nothing matches with these filters')
    })

    it('files an accepted proposal under the Box its coworker was in when it proposed', async () => {
        const result = JSON.parse(await propose(tools, { slug: 'objections', title: 'Objections', type: 'note', content: 'Too expensive: show the ROI.', tags: ['playbook'] }))
        await setAgentBoxes({ 'agent-sales': 'box-support' })
        await acceptProposal(result.proposalId, 'user:1')
        expect(await readPageFile('objections')).toMatchObject({ spaceId: 'box-sales', tags: ['playbook'], createdBy: 'agent:Sales' })
    })

    it('lists the pages and files of its Box first in its prompt', async () => {
        await setAgentBoxes({ 'agent-seo': 'box-marketing' })
        const shared = sharedTools(marketing)
        await runTool(shared.shared_write, { path: 'seo/keywords.csv', content: 'agency,ai' }, { toolCallId: 'c', messages: [] })
        expect(await listFileMeta()).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'seo/keywords.csv', createdBy: 'agent:seo-writer', spaceId: 'box-marketing' })]))
        const section = await buildBrainSection(false, 'agent-seo')
        expect(section).toContain('Filed under your Box, read these first:\n- [[seo-plan]] SEO plan (priorities) #seo #q1')
        expect(section).toContain('Files of the shared folder filed under your Box:\n- shared:seo/keywords.csv')
        expect(section.indexOf('[[seo-plan]]')).toBeLessThan(section.indexOf('[[company]]'))
        expect(await buildBrainSection()).not.toContain('Filed under your Box')
    })
})

describe('a page reserved to some readers', () => {
    const hr = { agent: { id: 'agent-payroll', config: { name: 'Payroll' } }, sessionId: 'session-hr', author: { id: 'u-lea', name: 'Léa' } } as unknown as RunContext
    const sales = { agent: { id: 'agent-closer', config: { name: 'Closer' } }, sessionId: 'session-sales', author: { id: 'u-tom', name: 'Tom' } } as unknown as RunContext
    const lea = { id: 'u-lea', all: false, boxes: ['box-hr'] }
    const tom = { id: 'u-tom', all: false, boxes: ['box-sales'] }
    const admin = { id: 'u-mike', all: true, boxes: 'all' as const }

    const writeSalaries = async () => {
        await setAgentBoxes({ 'agent-payroll': 'box-hr', 'agent-closer': 'box-sales' })
        await writePage('salary-bands', { title: 'Salary bands', type: 'team', content: 'Senior: 55 to 70 k. See [[company]].', sources: [], baseHash: null, force: true, author: 'user:1' })
        await writePage('hiring', { title: 'Hiring', type: 'note', content: 'Budget in [[salary-bands]].', sources: [], baseHash: null, force: true, author: 'user:1' })
        await setPageAccess('salary-bands', { members: [], boxes: ['box-hr'], coworkers: [] })
    }

    it('is read by a coworker of its Box, and does not exist for a coworker of another one', async () => {
        await writeSalaries()
        const payroll = brainTools(hr)
        const closer = brainTools(sales)
        expect(await call(payroll, 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        const hidden = await call(closer, 'brain_read', { slug: 'salary-bands' })
        expect(hidden).toContain('No page "salary-bands"')
        expect(hidden).not.toContain('salary-bands,')
        const found = await call(closer, 'brain_search', { query: 'senior salary', limit: 5, tags: null, onlyMyBox: null })
        expect(found).not.toContain('Senior: 55 to 70 k')
        expect(found).not.toMatch(/^\[\[salary-bands\]\]/m)
        expect(await call(closer, 'brain_read', { slug: 'hiring' })).not.toContain('linked from: [[salary-bands]]')
        expect(await buildBrainSection(false, 'agent-closer', { coworker: { id: 'agent-closer', spaceId: 'box-sales' } })).not.toContain('[[salary-bands]]')
        expect(await buildBrainSection(false, 'agent-payroll', { coworker: { id: 'agent-payroll', spaceId: 'box-hr' } })).toContain('[[salary-bands]]')
    })

    it('needs the person behind the run too, unless they read every page', async () => {
        await writeSalaries()
        expect(await call(brainTools({ ...hr, brainPerson: tom }), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
        expect(await call(brainTools({ ...hr, brainPerson: lea }), 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        expect(await call(brainTools({ ...hr, brainPerson: admin }), 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        expect(await call(brainTools({ ...sales, brainPerson: admin }), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
    })

    it('is read by the Chief of Staff for whoever reads it, and never when it runs on its own', async () => {
        await writeSalaries()
        expect(await call(foremanBrainTools(foremanCtx({ brainPerson: lea })), 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        expect(await call(foremanBrainTools(foremanCtx({ brainPerson: tom })), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
        expect(await call(foremanBrainTools(foremanCtx()), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
    })

    it('is read by a delegate as the coworker it works for', async () => {
        await writeSalaries()
        const delegateOf = (ctx: RunContext, extra: Record<string, unknown> = {}) => ({ ...ctx, ...extra, agent: { id: 'delegate-1', hubAgentId: ctx.agent.id, config: { name: `${ctx.agent.config.name} delegate`, kind: 'user' } } }) as unknown as RunContext
        expect(await call(brainTools(delegateOf(hr)), 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        expect(await call(brainTools(delegateOf(sales)), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
        expect(await call(brainTools(delegateOf(foremanCtx(), { brainPerson: lea })), 'brain_read', { slug: 'salary-bands' })).toContain('Senior: 55 to 70 k')
        expect(await call(brainTools(delegateOf(foremanCtx())), 'brain_read', { slug: 'salary-bands' })).toContain('No page "salary-bands"')
    })

    it('is neither overwritten nor proposed on by a run that may not read it', async () => {
        await writeSalaries()
        const closer = brainTools(sales)
        expect(await call(closer, 'brain_write', { slug: 'salary-bands', title: 'Mine', type: 'note', content: 'x', sources: ['told by the user in chat'], baseHash: null, tags: null })).toContain('is not available')
        expect(await propose(closer, { slug: 'salary-bands', title: 'Mine', type: 'note', content: 'x', tags: null })).toContain('is not available')
        expect((await readPageFile('salary-bands'))!.content).toContain('Senior: 55 to 70 k')
    })

    it('keeps who reads it through a write, outside its hash and its history', async () => {
        await writeSalaries()
        const before = await readPageFile('salary-bands')
        const revisions = (await listRevisions('salary-bands')).length
        await setPageAccess('salary-bands', { members: ['u-tom'], boxes: ['box-hr'], coworkers: [] })
        const after = await readPageFile('salary-bands')
        expect(after!.hash).toBe(before!.hash)
        expect((await listRevisions('salary-bands')).length).toBe(revisions)
        await writePage('salary-bands', { title: 'Salary bands', type: 'team', content: 'Senior: 60 to 75 k.', sources: [], baseHash: after!.hash, author: 'user:1' })
        expect((await readPageFile('salary-bands'))!.access).toEqual({ members: ['u-tom'], boxes: ['box-hr'], coworkers: [] })
    })
})
