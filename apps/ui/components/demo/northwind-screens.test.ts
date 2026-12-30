import {
    remoteComputerSettingsSchema,
    remoteFactsSchema,
    remoteJobSchema,
    vaultItemSummarySchema,
} from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { listAcademyGuidesAction } from '@/app/api/_actions/academy.actions'
import { requestConnectorAction } from '@/app/api/_actions/connector-requests.actions'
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
import type { BootParts } from '@/app/api/bootstrap/parts'

import { NORTHWIND_BACKEND } from './northwind-backend'

type Action = (...args: never[]) => Promise<unknown>

async function answerOf<A extends Action>(action: A, ...args: Parameters<A>): Promise<Awaited<ReturnType<A>>> {
    const answer = NORTHWIND_BACKEND.actions.find(([answered]) => answered === action)?.[1]
    if (!answer) throw new Error(`the demo answers nothing to ${action.name}`)
    return (await answer(...args)) as Awaited<ReturnType<A>>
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

const listingOf = async () => resultOf(await bootPart('vaultListing'))

// What each screen of the workspace menu reads as it opens: a part the demo leaves out shows an error or
// its skeleton for good (RER-1955).
const SCREEN_PARTS = {
    'Vault & Apps': ['vaultListing', 'vaultPaidAccounts', 'vaultCatalog'],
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
