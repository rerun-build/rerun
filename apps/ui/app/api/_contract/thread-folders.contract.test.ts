// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { SCOUT, THREAD, engine, resetCoworkerContract, restoreCoworkerContract, routineRuns, state } from './coworker-contract.harness'
import { mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { EngineRequestError } from '@/lib/engine/client'
import { callRoute, expectContract } from '@/test/mobile-contract'

const CLIENTS = { id: 'f-clients', name: 'Clients', parentId: null, sessionIds: ['eng-run-2'] }
const ACME = { id: 'f-acme', name: 'Acme', parentId: 'f-clients', sessionIds: ['eng-thread'] }

describe("the folders of a coworker's conversations in the mobile app", () => {
    beforeEach(() => {
        resetCoworkerContract()
        state.rows.sessions.push(...routineRuns.map(row => ({ ...row })))
        engine.listThreadFolders.mockResolvedValue([CLIENTS, ACME])
    })
    afterEach(restoreCoworkerContract)

    it('lists the folders, each with the conversations filed directly in it', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/thread-folders/route')
        expect(await expectContract(mobileApi.listThreadFolders, await callRoute(GET, mobileApi.listThreadFolders, { params: { id: SCOUT } }))).toEqual({
            folders: [
                { id: 'f-clients', name: 'Clients', parentId: null, count: 1, conversationIds: ['run-2'] },
                { id: 'f-acme', name: 'Acme', parentId: 'f-clients', count: 1, conversationIds: [THREAD] },
            ],
            available: true,
        })
    })

    it('says folders are unavailable on a machine that predates them', async () => {
        engine.supportsThreadFolders.mockResolvedValue(false)
        const { GET } = await import('@/app/api/v1/agents/[id]/thread-folders/route')
        expect(await expectContract(mobileApi.listThreadFolders, await callRoute(GET, mobileApi.listThreadFolders, { params: { id: SCOUT } }))).toEqual({ folders: [], available: false })
    })

    it('lists the threads of one folder, and leaves the filed ones out of the list of none', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/threads/route')
        const acme = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { folder: 'f-acme' } })
        expect(await expectContract(mobileApi.listGeneralThreads, acme)).toMatchObject({ threads: [{ id: THREAD, folderId: 'f-acme' }], before: null })
        const unfiled = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { folder: 'none' } })
        expect(await expectContract(mobileApi.listGeneralThreads, unfiled)).toMatchObject({ threads: [{ id: 'run-1', folderId: null }], before: null })
    })

    it('still lists every thread, without a folder, for a build that asks for none', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/threads/route')
        const page = (await expectContract(mobileApi.listGeneralThreads, await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT } }))) as { threads: { id: string; folderId?: string | null }[] }
        expect(page.threads.map(thread => thread.id)).toEqual([THREAD, 'run-2', 'run-1'])
        expect(page.threads.every(thread => thread.folderId === undefined)).toBe(true)
        expect(engine.listThreadFolders).not.toHaveBeenCalled()
    })

    it('leaves the filed threads out of the counts of their places when asked', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/thread-places/route')
        expect(await expectContract(mobileApi.listThreadPlaces, await callRoute(GET, mobileApi.listThreadPlaces, { params: { id: SCOUT }, query: { filed: 'out' } }))).toEqual({
            chats: 0,
            fromCoworkers: 0,
            routines: [{ name: 'Daily digest', byTitle: true, source: 'trigger', runs: 1, lastFailed: true }],
        })
    })

    it('creates a sub-folder, and refuses one inside a sub-folder', async () => {
        const { POST } = await import('@/app/api/v1/agents/[id]/thread-folders/route')
        engine.createThreadFolder.mockResolvedValue({ id: 'f-globex', name: 'Globex', parentId: 'f-clients', sessionIds: [] })
        expect(await expectContract(mobileApi.createThreadFolder, await callRoute(POST, mobileApi.createThreadFolder, { params: { id: SCOUT }, body: { name: 'Globex', parentId: 'f-clients' } }))).toEqual({ id: 'f-globex', name: 'Globex', parentId: 'f-clients', count: 0, conversationIds: [] })
        expect(engine.createThreadFolder).toHaveBeenCalledWith(expect.anything(), 'scout', null, { name: 'Globex', parentId: 'f-clients' })

        engine.createThreadFolder.mockRejectedValue(new EngineRequestError('a sub-folder holds no folder', 400))
        const deep = await callRoute(POST, mobileApi.createThreadFolder, { params: { id: SCOUT }, body: { name: 'Deeper', parentId: 'f-acme' } })
        expect(await expectContract(mobileApi.createThreadFolder, deep, 400)).toMatchObject({ code: 'threadFolderTooDeep' })
    })

    it('renames and deletes a folder, and answers 404 for one that is gone', async () => {
        const { PATCH, DELETE } = await import('@/app/api/v1/agents/[id]/thread-folders/[folderId]/route')
        engine.renameThreadFolder.mockResolvedValue()
        engine.deleteThreadFolder.mockResolvedValue()
        const renamed = await callRoute(PATCH, mobileApi.renameThreadFolder, { params: { id: SCOUT, folderId: 'f-acme' }, body: { name: 'Acme Corp' } })
        expect(renamed.status).toBe(204)
        await expectContract(mobileApi.renameThreadFolder, renamed)
        expect(engine.renameThreadFolder).toHaveBeenCalledWith(expect.anything(), 'scout', null, 'f-acme', 'Acme Corp')
        expect((await callRoute(DELETE, mobileApi.deleteThreadFolder, { params: { id: SCOUT, folderId: 'f-clients' } })).status).toBe(204)

        engine.deleteThreadFolder.mockRejectedValue(new EngineRequestError('folder not found', 404))
        const gone = await callRoute(DELETE, mobileApi.deleteThreadFolder, { params: { id: SCOUT, folderId: 'f-clients' } })
        expect(await expectContract(mobileApi.deleteThreadFolder, gone, 404)).toMatchObject({ code: 'threadFolderNotFound' })
    })

    it('files a conversation by its engine session, and answers 404 for one the coworker does not have', async () => {
        const { PUT } = await import('@/app/api/v1/agents/[id]/conversations/[conversationId]/folder/route')
        engine.fileConversation.mockResolvedValue()
        expect((await callRoute(PUT, mobileApi.fileConversation, { params: { id: SCOUT, conversationId: THREAD }, body: { folderId: 'f-clients' } })).status).toBe(204)
        expect(engine.fileConversation).toHaveBeenCalledWith(expect.anything(), 'scout', null, 'eng-thread', 'f-clients')

        const missing = await callRoute(PUT, mobileApi.fileConversation, { params: { id: SCOUT, conversationId: '00000000-0000-4000-8000-000000000000' }, body: { folderId: null } })
        expect(await expectContract(mobileApi.fileConversation, missing, 404)).toMatchObject({ code: 'conversationNotFound' })
    })
})
