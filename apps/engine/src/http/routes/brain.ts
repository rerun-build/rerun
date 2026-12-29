import { Hono } from 'hono'
import { brainAgentBoxesSchema, brainPageAccessRequestSchema, type BrainPageReader, brainConfirmSectionsSchema, brainFilesMetaWriteSchema, brainItemMetaPatchSchema, brainRevertSchema, brainPageWriteSchema, brainProposalAcceptSchema, brainProposalDismissSchema, brainProposalStatusSchema, brainSearchQuerySchema, brainSeedInputSchema } from '@rerun/contracts'
import { brainConflict, confirmSections, deletePage, getPage, getRevision, hiddenSlugs, listRevisions, readablePageFile, readablePages, revertPage, setPageAccess, setPageMeta, writePage } from '../../brain/pages.js'
import { brainReaderOf } from '../brain-reader.js'
import { exportPagesZip } from '../../brain/export.js'
import { listFileMeta, setFileMeta } from '../../brain/files.js'
import { setAgentBoxes } from '../../brain/boxes.js'
import { acceptProposal, countOpenProposals, dismissProposal, getProposal, listProposals } from '../../brain/proposals.js'
import { searchBrain } from '../../brain/search.js'
import { seedBrain } from '../../brain/seed.js'
import { notFound } from '../../lib/errors.js'

// The hub is the only caller and has already checked the person belongs to the workspace; it
// passes who they are as the author, and as the reader of the Brain (brain-reader.ts): a page they may
// not read answers 404, read or written, as if it did not exist.
export const brainRoutes = new Hono()

async function pageResponse(slug: string, reader: BrainPageReader) {
    const page = await getPage(slug, reader)
    if (!page) throw notFound('page')
    return { page, revisions: await listRevisions(slug) }
}

// A page that does not exist yet may be written by anyone the hub let through. A slug a hidden page
// holds is only ever taken: creating it conflicts, so the apps pick another one, and changing it reads
// as missing.
async function assertNotHidden(slug: string, reader: BrainPageReader, creating: boolean): Promise<void> {
    if (!(await hiddenSlugs(reader)).has(slug)) return
    throw creating ? brainConflict(`The slug "${slug}" is not available. Pick another one.`) : notFound('page')
}

async function assertReadable(slug: string, reader: BrainPageReader): Promise<void> {
    if (!(await readablePageFile(slug, reader))) throw notFound('page')
}

brainRoutes.get('/pages', async c => c.json({ pages: await readablePages(brainReaderOf(c)) }))

// Under /brain rather than /brain/pages, where a page could be named "export".
brainRoutes.get('/export', async c => {
    const zip = await exportPagesZip(brainReaderOf(c))
    return new Response(new Uint8Array(zip), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="brain-pages.zip"' } })
})

// A member searching has no Box of their own, so no Box is preferred: the hub decides which Boxes they see.
brainRoutes.get('/search', async c => {
    const { q, limit, tags, spaceId } = brainSearchQuerySchema.parse(c.req.query())
    return c.json(await searchBrain(q, { limit, tags, onlySpaceId: spaceId, hidden: await hiddenSlugs(brainReaderOf(c)) }))
})

brainRoutes.get('/pages/:slug', async c => c.json(await pageResponse(c.req.param('slug'), brainReaderOf(c))))

brainRoutes.put('/pages/:slug', async c => {
    const slug = c.req.param('slug')
    const reader = brainReaderOf(c)
    const body = brainPageWriteSchema.parse(await c.req.json())
    await assertNotHidden(slug, reader, !body.baseHash)
    await writePage(slug, body)
    return c.json(await pageResponse(slug, reader))
})

brainRoutes.patch('/pages/:slug/meta', async c => {
    const slug = c.req.param('slug')
    const reader = brainReaderOf(c)
    await assertReadable(slug, reader)
    await setPageMeta(slug, brainItemMetaPatchSchema.parse(await c.req.json()))
    return c.json(await pageResponse(slug, reader))
})

// The hub decided who may change it and keeps the person who does among the readers.
brainRoutes.put('/pages/:slug/access', async c => {
    const slug = c.req.param('slug')
    const reader = brainReaderOf(c)
    await assertReadable(slug, reader)
    const { access } = brainPageAccessRequestSchema.parse(await c.req.json())
    await setPageAccess(slug, access)
    return c.json(await pageResponse(slug, reader))
})

brainRoutes.get('/files/meta', async c => c.json({ files: await listFileMeta() }))

brainRoutes.put('/files/meta', async c => {
    await setFileMeta(brainFilesMetaWriteSchema.parse(await c.req.json()))
    return c.json({ files: await listFileMeta() })
})

brainRoutes.put('/agent-boxes', async c => {
    const { boxes } = brainAgentBoxesSchema.parse(await c.req.json())
    await setAgentBoxes(boxes)
    return c.json({ ok: true })
})

brainRoutes.delete('/pages/:slug', async c => {
    const slug = c.req.param('slug')
    await assertReadable(slug, brainReaderOf(c))
    await deletePage(slug)
    return c.json({ ok: true })
})

brainRoutes.get('/pages/:slug/revisions/:rid', async c => {
    await assertReadable(c.req.param('slug'), brainReaderOf(c))
    const found = await getRevision(c.req.param('slug'), c.req.param('rid'))
    if (!found) throw notFound('revision')
    return c.json(found)
})

brainRoutes.post('/pages/:slug/revert/:rid', async c => {
    const slug = c.req.param('slug')
    const reader = brainReaderOf(c)
    await assertReadable(slug, reader)
    const { author, expectedHash } = brainRevertSchema.parse(await c.req.json())
    await revertPage(slug, c.req.param('rid'), author, expectedHash)
    return c.json(await pageResponse(slug, reader))
})

brainRoutes.post('/pages/:slug/confirm', async c => {
    const slug = c.req.param('slug')
    const reader = brainReaderOf(c)
    await assertReadable(slug, reader)
    const { headings } = brainConfirmSectionsSchema.parse(await c.req.json())
    await confirmSections(slug, headings)
    return c.json(await pageResponse(slug, reader))
})

brainRoutes.get('/proposals', async c => {
    const status = brainProposalStatusSchema.optional().parse(c.req.query('status') || undefined)
    const hidden = await hiddenSlugs(brainReaderOf(c))
    return c.json({ proposals: (await listProposals(status)).filter(proposal => !hidden.has(proposal.slug)) })
})

async function assertProposalShown(id: string, reader: BrainPageReader): Promise<void> {
    const row = await getProposal(id)
    if (row && (await hiddenSlugs(reader)).has(row.slug)) throw notFound('proposal')
}

brainRoutes.get('/proposals/count', async c => c.json({ count: await countOpenProposals(await hiddenSlugs(brainReaderOf(c))) }))

brainRoutes.post('/proposals/:pid/accept', async c => {
    const { decidedBy, ...edits } = brainProposalAcceptSchema.parse(await c.req.json())
    await assertProposalShown(c.req.param('pid'), brainReaderOf(c))
    return c.json({ proposal: await acceptProposal(c.req.param('pid'), decidedBy, edits) })
})

brainRoutes.post('/proposals/:pid/dismiss', async c => {
    const { decidedBy } = brainProposalDismissSchema.parse(await c.req.json())
    await assertProposalShown(c.req.param('pid'), brainReaderOf(c))
    return c.json({ proposal: await dismissProposal(c.req.param('pid'), decidedBy) })
})

brainRoutes.post('/seed', async c => {
    const { pages } = brainSeedInputSchema.parse(await c.req.json())
    return c.json(await seedBrain(pages))
})
