import {
    brainAccessDirectorySchema,
    brainOverviewSchema,
    brainPageResponseSchema,
    brainProposalsListSchema,
    remoteComputerSettingsSchema,
    remoteFactsSchema,
    remoteJobSchema,
    sharedFilesSchema,
    sharedTablesSchema,
    vaultItemSummarySchema,
} from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { listAcademyGuidesAction } from '@/app/api/_actions/academy.actions'
import { seedCompanyBrainAction } from '@/app/api/_actions/brain-seed.actions'
import {
    confirmBrainSectionsAction,
    createBrainSkillAction,
    decideBrainProposalAction,
    deleteBrainPageAction,
    deleteBrainSkillAction,
    listBrainFileMetaAction,
    listBrainSkillRevisionsAction,
    listShareableSkillsAction,
    readBrainPageAction,
    readBrainRevisionAction,
    readBrainSkillRevisionAction,
    revertBrainPageAction,
    revertBrainSkillAction,
    saveBrainPageAction,
    setBrainFilesMetaAction,
    setBrainPageAccessAction,
    setBrainPageMetaAction,
    setBrainSkillAudienceAction,
    setBrainSkillEditorsAction,
    setBrainSkillJoinLockAction,
    shareSkillToBrainAction,
    updateBrainSkillAction,
} from '@/app/api/_actions/brain.actions'
import { requestConnectorAction } from '@/app/api/_actions/connector-requests.actions'
import {
    attachRowFileAction,
    deleteTableViewAction,
    removeRowFileAction,
    requestRowFileAction,
    saveTableViewAction,
    setRowFileStatusAction,
    setTableViewWidthAction,
    updateTableRowAction,
} from '@/app/api/_actions/data-views.actions'
import { getPublishedAction, getPublishedDataAction, listPageDomainsAction, listWorkspacePublishedAction, unpublishLinkAction, updatePublishedAccessAction, updatePublishedDataAction } from '@/app/api/_actions/publish.actions'
import { computerJobsAction, listComputersAction, removeMcpLaunchAction, removeScreenGrantAction, stopComputerJobAction, unlinkComputerAction, updateComputerSettingsAction } from '@/app/api/_actions/remote-computers.actions'
import { getCatalogServicesBySlugsAction } from '@/app/api/_actions/services.actions'
import {
    addVaultApiAction,
    addVaultMcpAction,
    addVaultSecretAction,
    addVaultServiceAction,
    attachVaultEntryAction,
    deleteVaultEntryAction,
    detachVaultEntryAction,
    editVaultMcpAction,
    markVaultEntryAuthorizedAction,
    reconfigureVaultServiceAction,
    renameVaultEntryAction,
    replaceVaultSecretAction,
    setVaultEntryAskBeforeWritingAction,
    setVaultEntryCoworkersAction,
    shareVaultEntryAction,
    testVaultEntryAction,
    vaultCatalogAction,
    vaultEntryUsageAction,
} from '@/app/api/_actions/vault.actions'
import { deleteWorkspaceTableRowsAction, dropWorkspaceTableAction, purgeWorkspaceTableAction } from '@/app/api/_actions/workspace-db.actions'
import { deleteWorkspaceFileAction, readWorkspaceFileAction, renameWorkspaceFileAction, writeWorkspaceFileAction } from '@/app/api/_actions/workspace-file.actions'
import type { BootParts } from '@/app/api/bootstrap/parts'
import { parseHubRead, type HubReadAnswer, type HubReadArgs, type HubReadName } from '@/app/api/reads/reads'

import { NORTHWIND_BACKEND } from './northwind-backend'

type Action = (...args: never[]) => Promise<unknown>

async function answerOf<A extends Action>(action: A, ...args: Parameters<A>): Promise<Awaited<ReturnType<A>>> {
    const answer = NORTHWIND_BACKEND.actions.find(([answered]) => answered === action)?.[1]
    if (!answer) throw new Error(`the demo answers nothing to ${action.name}`)
    return (await answer(...args)) as Awaited<ReturnType<A>>
}

async function readOf<K extends HubReadName>(name: K, ...args: HubReadArgs<K>): Promise<HubReadAnswer<K>> {
    const body = { name, args }
    expect(parseHubRead(body), name).not.toBeNull()
    const line = await NORTHWIND_BACKEND.routes['POST /api/reads']({ url: new URL('http://demo.test/api/reads'), method: 'POST', params: {}, body })
    expect(line, name).toHaveProperty('data')
    return (line as { data: HubReadAnswer<K> }).data
}

async function bootLine(key: string): Promise<unknown> {
    const url = new URL(`http://demo.test/api/bootstrap?parts=${key}`)
    const response = (await NORTHWIND_BACKEND.routes['/api/bootstrap']({ url, method: 'GET', params: {}, body: null })) as Response
    return JSON.parse(await response.text())
}

async function bootPart<K extends keyof BootParts>(name: K, id?: string): Promise<BootParts[K]> {
    const key = id ? `${name}:${id}` : name
    const line = await bootLine(key)
    expect(line, key).not.toHaveProperty('error')
    return (line as { data: BootParts[K] }).data
}

function resultOf<T>(answer: { ok: true; result: T } | { ok: false }): T {
    if (!answer.ok) throw new Error('the demo refused')
    return answer.result
}

async function overview() {
    const read = brainOverviewSchema.parse(await bootPart('brainOverview'))
    if (!read.available) throw new Error('the Brain of the demo is not available')
    return read
}

async function detailOf(slug: string) {
    return brainPageResponseSchema.parse(await bootPart('brainPage', slug))
}

const listingOf = async () => resultOf(await bootPart('vaultListing'))

// What each screen of the workspace menu reads as it opens: a part the demo leaves out shows an error or
// its skeleton for good (RER-1955).
const SCREEN_PARTS = {
    'Vault & Apps': ['vaultListing', 'vaultPaidAccounts', 'vaultCatalog'],
    Brain: ['brainOverview', 'brainProposalList', 'brainAccess', 'sharedTables', 'sharedFiles'],
}

describe('the screens of the Northwind workspace menu', () => {
    it.each(Object.entries(SCREEN_PARTS))('answers what %s reads as it opens', async (_screen, parts) => {
        for (const part of parts) {
            const line = await bootLine(part)
            expect(line, part).not.toHaveProperty('error')
            expect(line, part).not.toMatchObject({ data: null })
            expect(line, part).not.toMatchObject({ data: { ok: false } })
            expect(line, part).not.toMatchObject({ data: { success: false } })
        }
    })

    it('answers the AI connections read again', () => {
        expect(NORTHWIND_BACKEND.routes).toHaveProperty(['/api/ai-connections'])
    })

    it('lists the guides of the Academy', async () => {
        expect((await answerOf(listAcademyGuidesAction)).length).toBeGreaterThan(0)
    })
})

describe('the Vault of the demo', () => {
    it('lists valid entries, each held by coworkers of the workspace', async () => {
        const listing = await listingOf()
        expect(listing.entries.length).toBeGreaterThan(0)
        const known = new Set(listing.coworkers.map(coworker => coworker.id))
        for (const entry of listing.entries) {
            vaultItemSummarySchema.parse(entry)
            expect(entry.coworkers.length, entry.name).toBeGreaterThan(0)
            expect(entry.coworkers.filter(coworker => !known.has(coworker.id)), entry.name).toEqual([])
        }
    })

    it('draws every entry with the look of its app', async () => {
        const slugs = (await listingOf()).entries.flatMap(entry => (entry.slug ? [entry.slug] : []))
        const services = await answerOf(getCatalogServicesBySlugsAction, slugs)
        expect(services.map(service => service.slug)).toEqual(slugs)
        expect(services.filter(service => !service.icon)).toEqual([])
        expect(resultOf(await answerOf(vaultCatalogAction)).map(app => app.slug)).toEqual(expect.arrayContaining(slugs))
    })

    it('answers every change of an entry', async () => {
        const [entry] = (await listingOf()).entries
        const [coworker] = entry.coworkers
        const answers = [
            await answerOf(attachVaultEntryAction, entry.id, coworker.id),
            await answerOf(detachVaultEntryAction, entry.id, coworker.id),
            await answerOf(setVaultEntryCoworkersAction, entry.id, [coworker.id], true),
            await answerOf(shareVaultEntryAction, entry.id, true),
            await answerOf(renameVaultEntryAction, entry.id, 'Main account'),
            await answerOf(replaceVaultSecretAction, entry.id, {}),
            await answerOf(setVaultEntryAskBeforeWritingAction, entry.id, true),
            await answerOf(vaultEntryUsageAction, entry.id),
            await answerOf(testVaultEntryAction, entry.id),
            await answerOf(markVaultEntryAuthorizedAction, entry.id),
            await answerOf(editVaultMcpAction, entry.id, { name: 'Server' }),
            await answerOf(addVaultMcpAction, { name: 'Server', url: 'https://mcp.northwind.example' }),
            await answerOf(addVaultSecretAction, { name: 'Key', key: 'KEY', value: 'x' }),
            await answerOf(addVaultApiAction, { name: 'API' } as Parameters<typeof addVaultApiAction>[0]),
            await answerOf(requestConnectorAction, { description: 'An app of ours' }),
        ]
        expect(answers.filter(answer => !answer.ok)).toEqual([])
    })

    it('opens the sign-in of an app, and refuses it in words', async () => {
        const connected = new Set((await listingOf()).entries.map(entry => entry.slug))
        const app = resultOf(await answerOf(vaultCatalogAction)).find(candidate => !connected.has(candidate.slug))
        const added = resultOf(await answerOf(addVaultServiceAction, { slug: app!.slug, values: {} } as Parameters<typeof addVaultServiceAction>[0]))
        expect(added.status).toBe('needs_auth')
        expect(resultOf(await answerOf(reconfigureVaultServiceAction, added.item.id, {})).status).toBe('needs_auth')
        for (const path of ['POST /api/oauth/composio/start', 'POST /api/oauth/managed/:provider/start']) {
            const response = (await NORTHWIND_BACKEND.routes[path]({ url: new URL('http://demo.test'), method: 'POST', params: {}, body: null })) as Response
            expect(response.ok, path).toBe(false)
            expect(await response.json(), path).toMatchObject({ error: expect.stringMatching(/demo/) })
        }
    })

    it('keeps every change of an entry once the Vault is read again', async () => {
        const [, entry] = (await listingOf()).entries
        const [first, second] = entry.coworkers
        const read = async () => (await listingOf()).entries.find(({ id }) => id === entry.id)!

        await answerOf(detachVaultEntryAction, entry.id, first.id)
        await answerOf(setVaultEntryCoworkersAction, entry.id, [second.id], false)
        expect((await read()).agentIds).toEqual(entry.agentIds.filter(id => id !== first.id && id !== second.id))
        await answerOf(attachVaultEntryAction, entry.id, first.id)
        expect((await read()).agentIds).toContain(first.id)
        expect((await read()).coworkers.map(({ id }) => id)).toContain(first.id)

        await answerOf(shareVaultEntryAction, entry.id, true)
        await answerOf(renameVaultEntryAction, entry.id, 'Main account')
        await answerOf(setVaultEntryAskBeforeWritingAction, entry.id, true)
        expect(await read()).toMatchObject({ sharedWithAll: true, customLabel: 'Main account', mcpServers: [{ askBeforeWriting: true }] })
        await answerOf(renameVaultEntryAction, entry.id, null)
        expect((await read()).customLabel).toBeUndefined()

        await answerOf(deleteVaultEntryAction, entry.id)
        expect(await read()).toBeUndefined()
    })
})

describe('the computers of the demo', () => {
    it('lists computers with valid settings, and the jobs of each', async () => {
        const list = await answerOf(listComputersAction)
        if (!list.ok) throw new Error('refused')
        expect(list.engine).toBe('ok')
        expect(list.computers.length).toBeGreaterThan(0)
        for (const computer of list.computers) {
            remoteComputerSettingsSchema.parse(computer.settings)
            remoteFactsSchema.parse(computer.facts)
            const read = await answerOf(computerJobsAction, computer.id)
            if (!read.ok) throw new Error('refused')
            const jobs = (read.jobs ?? []).map(job => remoteJobSchema.parse(job))
            expect(jobs.filter(job => job.state === 'running').length, computer.name).toBe(computer.runningJobs)
        }
    })

    it('answers every change of a computer', async () => {
        const answers = [
            await answerOf(updateComputerSettingsAction, 'any', { unattended: false }),
            await answerOf(unlinkComputerAction, 'any'),
            await answerOf(removeScreenGrantAction, 'any', 'grant'),
            await answerOf(removeMcpLaunchAction, 'any', 'launch'),
            await answerOf(stopComputerJobAction, { id: 'any' }, 'job'),
        ]
        expect(answers.filter(answer => !answer.ok)).toEqual([])
    })

    it('keeps every change of a computer once the list is read again', async () => {
        const read = async () => {
            const list = await answerOf(listComputersAction)
            if (!list.ok) throw new Error('refused')
            return list.computers
        }
        const busy = (await read()).find(computer => computer.runningJobs > 0)!
        const shown = async () => (await read()).find(({ id }) => id === busy.id)

        await answerOf(updateComputerSettingsAction, busy.id, { unattended: false })
        await answerOf(updateComputerSettingsAction, busy.id, { screenAlways: true })
        expect((await shown())?.settings).toEqual({ ...busy.settings, unattended: false, screenAlways: true })

        const jobsOf = async () => {
            const answer = await answerOf(computerJobsAction, busy.id)
            return answer.ok ? (answer.jobs ?? []) : []
        }
        const running = (await jobsOf()).find(job => job.state === 'running')!
        await answerOf(stopComputerJobAction, { id: busy.id }, running.id)
        expect((await jobsOf()).find(job => job.id === running.id)).toMatchObject({ state: 'stopped', endedAt: expect.any(String) })
        expect(await shown()).toMatchObject({ status: 'online', runningJobs: 0 })

        await answerOf(unlinkComputerAction, busy.id)
        expect(await shown()).toBeUndefined()
    })
})

describe('the Brain of the demo', () => {
    it('opens every page it lists, and every page they link to', async () => {
        const { pages } = await overview()
        expect(pages.length).toBeGreaterThan(5)
        const slugs = new Set(pages.map(page => page.slug))
        for (const { slug } of pages) {
            const { page, revisions } = await detailOf(slug)
            expect(page.slug).toBe(slug)
            expect([...page.links, ...page.backlinks.map(link => link.slug)].filter(link => !slugs.has(link)), slug).toEqual([])
            expect(revisions[0]?.hash, slug).toBe(page.hash)
            expect(await answerOf(readBrainPageAction, slug)).toEqual({ page, revisions })
            for (const revision of revisions) expect(await answerOf(readBrainRevisionAction, slug, revision.id), slug).toMatchObject({ content: expect.any(String) })
        }
        expect(await bootPart('brainPage', 'no-such-page')).toBeNull()
    })

    it('counts the proposals it lists, each on a page that exists', async () => {
        const { openProposals, pages } = await overview()
        const { proposals } = brainProposalsListSchema.parse({ proposals: await bootPart('brainProposalList') })
        expect(proposals.length).toBe(openProposals)
        expect(await bootPart('brainProposals')).toBe(openProposals)
        for (const proposal of proposals) {
            const { page } = await detailOf(proposal.slug)
            expect(pages.map(({ slug }) => slug)).toContain(proposal.slug)
            expect(proposal.baseHash).toBe(page.hash)
            expect(proposal.currentContent).toBe(page.content)
            expect(await answerOf(decideBrainProposalAction, proposal.id, 'accept')).toMatchObject({ ok: true, proposal: { status: 'accepted' } })
            expect((await detailOf(proposal.slug)).page.content).toBe(proposal.content)
        }
        expect((await overview()).openProposals).toBe(0)
        expect(await bootPart('brainProposals')).toBe(0)
        expect(await bootPart('brainProposalList')).toEqual([])
    })

    it('keeps what a visitor types in a page', async () => {
        const input = { title: 'Pricing', type: 'note' as const, content: 'Typed by a visitor', sources: [], baseHash: null }
        const slug = (await overview()).pages[0].slug
        for (const saved of [await answerOf(saveBrainPageAction, slug, input), await answerOf(saveBrainPageAction, 'pricing', input)]) {
            if (!saved.ok) throw new Error('refused')
            expect(brainPageResponseSchema.parse(saved.detail).page).toMatchObject({ title: input.title, content: input.content })
            expect(await answerOf(readBrainPageAction, saved.detail.page.slug)).toEqual(saved.detail)
        }
    })

    it('keeps the tags, the Box and the readers of a page, one its visitor wrote included', async () => {
        const { boxes, pages } = await overview()
        const input = { title: 'Partners', type: 'note' as const, content: 'See [[brume|Brume]].', sources: [], baseHash: null }
        await answerOf(saveBrainPageAction, 'partners', input, { spaceId: boxes[0].id })
        expect((await detailOf('partners')).page).toMatchObject({ spaceId: boxes[0].id, links: ['brume'] })
        expect((await detailOf('brume')).page.backlinks).toContainEqual({ slug: 'partners', title: 'Partners' })

        const access = { members: [], boxes: [boxes[1].id], coworkers: [] }
        for (const slug of [pages[1].slug, 'partners']) {
            const filed = await answerOf(setBrainPageMetaAction, slug, { tags: ['new'], spaceId: boxes[1].id })
            const shared = await answerOf(setBrainPageAccessAction, slug, access)
            if (!filed.ok || !shared.ok) throw new Error('refused')
            expect(filed.value.page).toMatchObject({ slug, tags: ['new'], spaceId: boxes[1].id })
            expect(shared.value.page).toMatchObject({ slug, tags: ['new'], spaceId: boxes[1].id, access })
            expect((await overview()).pages.find(page => page.slug === slug)).toMatchObject({ tags: ['new'], spaceId: boxes[1].id, access })
        }

        await answerOf(deleteBrainPageAction, 'partners')
        expect((await overview()).pages.map(page => page.slug)).toEqual(expect.not.arrayContaining(['partners']))
        expect(await bootPart('brainPage', 'partners')).toBeNull()
    })

    it('keeps the filing of every file when one is filed', async () => {
        const before = (await overview()).files
        const [first, second] = before.filter(file => file.kind === 'file')
        await answerOf(setBrainFilesMetaAction, { paths: [first.path], tags: ['one'] })
        const filed = await answerOf(setBrainFilesMetaAction, { paths: [second.path], tags: ['two'] })
        if (!filed.ok) throw new Error('refused')
        const expected = before.map(file => (file.path === first.path ? { ...file, tags: ['one'] } : file.path === second.path ? { ...file, tags: ['two'] } : file))
        expect(filed.value).toEqual(expected)
        expect((await overview()).files).toEqual(expected)
        expect(await answerOf(listBrainFileMetaAction)).toEqual(expected)
    })

    it('keeps who uses a skill, who edits it and what it says', async () => {
        const [{ slug }] = (await overview()).skills
        const audience = { boxes: [], coworkers: ['any'] }
        await answerOf(setBrainSkillAudienceAction, slug, audience)
        await answerOf(setBrainSkillEditorsAction, slug, ['any'])
        await answerOf(setBrainSkillJoinLockAction, slug, true)
        const updated = await answerOf(updateBrainSkillAction, slug, { body: 'Do it.' })
        const kept = { slug, audience, editors: ['any'], joinLocked: true, body: 'Do it.' }
        expect(updated).toMatchObject({ ok: true, skill: kept })
        expect((await overview()).skills.find(skill => skill.slug === slug)).toMatchObject(kept)

        const text = { description: '', body: 'Do it.' }
        await answerOf(createBrainSkillAction, { name: 'Write a brief', ...text })
        await answerOf(createBrainSkillAction, { name: 'Review a brief', ...text })
        const slugs = async () => (await overview()).skills.map(skill => skill.slug)
        expect(await slugs()).toEqual(expect.arrayContaining(['write-a-brief', 'review-a-brief']))
        await answerOf(deleteBrainSkillAction, 'write-a-brief')
        expect(await slugs()).toEqual(expect.not.arrayContaining(['write-a-brief']))
    })

    it('answers every change of a page, of a file and of a skill', async () => {
        const { pages, skills } = await overview()
        const [{ slug }] = pages
        const [skill] = skills
        const text = { name: 'Skill', description: '', body: 'Do it.' }
        const answers = [
            await answerOf(setBrainPageMetaAction, slug, { tags: ['new'] }),
            await answerOf(setBrainPageAccessAction, slug, null),
            await answerOf(confirmBrainSectionsAction, slug, null),
            await answerOf(revertBrainPageAction, slug, 'any'),
            await answerOf(deleteBrainPageAction, 'no-such-page'),
            await answerOf(setBrainFilesMetaAction, { paths: ['a.md'], tags: [] }),
            await answerOf(seedCompanyBrainAction),
            await answerOf(createBrainSkillAction, text),
            await answerOf(updateBrainSkillAction, skill.slug, text),
            await answerOf(setBrainSkillAudienceAction, skill.slug, null),
            await answerOf(setBrainSkillEditorsAction, skill.slug, []),
            await answerOf(setBrainSkillJoinLockAction, skill.slug, true),
            await answerOf(revertBrainSkillAction, skill.slug, 'any'),
            await answerOf(shareSkillToBrainAction, 'any', skill.slug),
            await answerOf(deleteBrainSkillAction, 'no-such-skill'),
        ]
        expect(answers.filter(answer => !answer.ok)).toEqual([])
        expect(await answerOf(listShareableSkillsAction)).toEqual([])
        const revisions = await answerOf(listBrainSkillRevisionsAction, skill.slug)
        expect(await answerOf(readBrainSkillRevisionAction, skill.slug, revisions![0].id)).not.toBeNull()
    })

    it('names the members a page can be shared with', async () => {
        expect(brainAccessDirectorySchema.parse(await bootPart('brainAccess')).members.length).toBeGreaterThan(0)
    })
})

describe('the shared folder and the database of the demo', () => {
    it('opens every folder and every file, filed as the Brain says', async () => {
        const filed = new Map((await overview()).files.map(file => [file.path, file.kind]))
        const seen: string[] = []
        const walk = async (dir: string) => {
            const { entries } = sharedFilesSchema.parse(dir ? await readOf('sharedFiles', dir) : await bootPart('sharedFiles'))
            expect(entries.length, dir).toBeGreaterThan(0)
            for (const entry of entries) {
                const path = dir ? `${dir}/${entry.name}` : entry.name
                seen.push(path)
                if (entry.type === 'dir') await walk(path)
                else expect((await answerOf(readWorkspaceFileAction, path)).content, path).not.toBe('')
            }
        }
        await walk('')
        expect(seen.sort()).toEqual([...filed.keys()].sort())
        expect(await answerOf(listBrainFileMetaAction)).toHaveLength(filed.size)
    })

    it('answers every change of a file', async () => {
        expect(await answerOf(writeWorkspaceFileAction, 'a.md', 'text', null)).toEqual({ success: true })
        await answerOf(renameWorkspaceFileAction, 'a.md', 'b.md')
        await answerOf(deleteWorkspaceFileAction, 'a.md')
    })

    it('reads the rows of every table it lists', async () => {
        const read = await bootPart('sharedTables')
        if (!read.success) throw new Error('refused')
        const { tables } = sharedTablesSchema.parse(read)
        expect(tables.length).toBeGreaterThan(0)
        for (const table of tables) {
            const first = table.columns[0].name
            const page = await readOf('sharedTableRows', table.name, { limit: 2, offset: 1, sort: first, dir: 'desc' })
            expect(page).toMatchObject({ total: table.rows, columns: table.columns.map(column => column.name) })
            expect(page!.rows).toHaveLength(2)
            const value = page!.rows[0][first] as string
            const found = await readOf('sharedTableRows', table.name, { limit: 50, offset: 0, where: [{ column: first, equals: value }] })
            expect(found!.rows).toContainEqual(page!.rows[0])
            expect(await readOf('sharedTableRows', table.name, { limit: 50, offset: 0, q: 'nothing matches this' })).toMatchObject({ rows: [], total: 0 })
        }
    })

    it('keeps each view of a table, whatever the width of its columns', async () => {
        const shared = { kind: 'shared' as const }
        const saved = async (name: string) => {
            const answer = await answerOf(saveTableViewAction, shared, 'leads', { name, layout: 'board', groupBy: 'stage' })
            if (!answer.success) throw new Error('refused')
            return answer.view
        }
        const views = [await saved('By stage'), await saved('Pipeline')]
        const listed = async (table: string) => {
            const answer = await readOf('tableViews', shared, table)
            if (!answer.success) throw new Error('refused')
            return answer.views
        }
        expect(await listed('leads')).toEqual(views)
        expect(new Set(views.map(view => view.id)).size).toBe(2)
        expect(await listed('invoices')).toEqual([])

        const [{ id }] = views
        await answerOf(setTableViewWidthAction, shared, 'leads', id, 'company', 120)
        expect(await answerOf(setTableViewWidthAction, shared, 'leads', id, 'value', 80)).toEqual({ success: true, view: { ...views[0], widths: { company: 120, value: 80 } } })
        await answerOf(setTableViewWidthAction, shared, 'leads', id, 'company', null)
        expect((await listed('leads'))[0].widths).toEqual({ value: 80 })
        await answerOf(saveTableViewAction, shared, 'leads', { name: 'Renamed', layout: 'list' }, id)
        expect((await listed('leads')).map(view => view.name)).toEqual(['Renamed', 'Pipeline'])

        for (const view of views) await answerOf(deleteTableViewAction, shared, 'leads', view.id)
        expect(await listed('leads')).toEqual([])
    })

    it('answers every change of a table', async () => {
        const shared = { kind: 'shared' as const }
        const view = { name: 'By owner', layout: 'table' as const }
        const upload = { path: 'a.md', name: 'a.md', size: 1, mime: 'text/markdown' }
        const answers = [
            await readOf('tableViews', shared, 'leads'),
            await answerOf(saveTableViewAction, shared, 'leads', view, 'view'),
            await answerOf(setTableViewWidthAction, shared, 'leads', 'view', 'company', 120),
            await answerOf(deleteTableViewAction, shared, 'leads', 'view'),
            await readOf('tableGroups', shared, 'leads', { groupBy: 'stage' }),
            await answerOf(updateTableRowAction, shared, 'leads', 1, { stage: 'Won' }),
            await readOf('rowFiles', shared, 'leads', 1),
            await answerOf(requestRowFileAction, shared, 'leads', 1, 'Contract'),
            await answerOf(attachRowFileAction, shared, 'leads', 1, upload),
            await answerOf(setRowFileStatusAction, shared, 'leads', 'file', 'verified'),
            await answerOf(removeRowFileAction, shared, 'leads', 'file'),
        ]
        expect(answers.filter(answer => !answer.success)).toEqual([])
        const changes = [await answerOf(deleteWorkspaceTableRowsAction, 'leads', [1]), await answerOf(dropWorkspaceTableAction, 'leads'), await answerOf(purgeWorkspaceTableAction, 'leads')]
        expect(changes.filter(change => !change.success)).toEqual([])
    })

    it('opens the share settings of every published page', async () => {
        const files = await answerOf(listWorkspacePublishedAction)
        expect(files.length).toBeGreaterThan(0)
        for (const file of files) {
            expect(await answerOf(getPublishedAction, file.slug)).toEqual(file)
            const answers = [
                await answerOf(getPublishedDataAction, file.slug),
                await answerOf(updatePublishedDataAction, file.slug, []),
                await answerOf(updatePublishedAccessAction, file.slug, { access: 'workspace' }),
                await answerOf(unpublishLinkAction, file.slug),
            ]
            expect(answers.filter(answer => !answer.ok)).toEqual([])
        }
        expect(await answerOf(listPageDomainsAction)).toMatchObject({ ok: true, available: false })
    })
})
