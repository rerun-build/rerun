import { beforeEach, describe, expect, it, vi } from 'vitest'

import { setConversationPinAction } from '@/app/api/_actions/session.actions'
import { readConversationsById, readWorkspaceConversations, type WorkspaceConversationPage, type WorkspaceConversationRow } from '@/lib/chat/workspace-conversations'

import { useWorkspaceConversationsStore, type WorkspaceConversationsScope } from './workspace-conversations.store'

vi.mock('@/app/api/_actions/session.actions', () => ({ setConversationPinAction: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/chat/workspace-conversations', () => ({ WORKSPACE_CONVERSATIONS_PAGE: 50, readWorkspaceConversations: vi.fn(), readConversationsById: vi.fn() }))

const readPage = vi.mocked(readWorkspaceConversations)
const readById = vi.mocked(readConversationsById)
const savePin = vi.mocked(setConversationPinAction)

const SCOPE: WorkspaceConversationsScope = { workspaceId: 7, userId: 'ada', routines: false, coworkerIds: ['scout'], foreman: { rowId: 'chief', ownerId: 'ada' } }

const at = (minute: number) => new Date(Date.UTC(2026, 10, 19, 8, minute)).toISOString()
const row = (id: string, minute: number, more: Partial<WorkspaceConversationRow> = {}) => ({ id, agent_id: 'scout', title: id, status: 'idle', archived_at: null, updated_at: at(minute), ...more }) as WorkspaceConversationRow
const page = (rows: WorkspaceConversationRow[], before: string | null = null, pins: string[] | null = []): WorkspaceConversationPage => ({ rows, before, pins })

const store = () => useWorkspaceConversationsStore.getState()
const held = () => [...(store().rows?.keys() ?? [])].sort()
const settle = () => new Promise(resolve => setTimeout(resolve))

function pendingPage() {
    let answer!: (value: WorkspaceConversationPage) => void
    readPage.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
    return (value: WorkspaceConversationPage) => {
        answer(value)
        return settle()
    }
}

async function opened(...rows: WorkspaceConversationRow[]) {
    readPage.mockResolvedValueOnce(page(rows))
    store().open(SCOPE)
    await settle()
}

beforeEach(() => {
    store().close()
    readPage.mockReset().mockResolvedValue(page([]))
    readById.mockReset().mockResolvedValue([])
})

describe('the conversations of the workspace', () => {
    it('follows what is created, renamed, archived and deleted', async () => {
        await opened(row('quote', 1))
        store().applySession(row('fresh', 2))
        store().applySession(row('quote', 3, { title: 'Quote for Perrin' }))
        expect(held()).toEqual(['fresh', 'quote'])
        expect(store().rows?.get('quote')?.title).toBe('Quote for Perrin')
        store().applySession(row('fresh', 4, { archived_at: at(4) }))
        store().forget('quote')
        expect(held()).toEqual([])
    })

    it('ignores a coworker out of reach, a late event, and the deletion of a row it does not hold', async () => {
        await opened(row('quote', 5))
        const { rows } = store()
        store().applySession(row('other', 6, { agent_id: 'stranger' }))
        store().applySession(row('quote', 4, { title: 'Before' }))
        store().forget('elsewhere')
        expect(store().rows).toBe(rows)
    })

    it('keeps what the channel said while a read was on its way', async () => {
        const answer = pendingPage()
        store().open(SCOPE)
        store().applySession(row('fresh', 9))
        store().applySession(row('quote', 8, { title: 'Renamed' }))
        store().forget('gone')
        await answer(page([row('quote', 1), row('gone', 2)]))
        expect(held()).toEqual(['fresh', 'quote'])
        expect(store().rows?.get('quote')?.title).toBe('Renamed')
    })

    it('drops the answer of the workspace just left', async () => {
        const answer = pendingPage()
        store().open(SCOPE)
        readPage.mockResolvedValueOnce(page([row('here', 1)]))
        store().open({ ...SCOPE, workspaceId: 8 })
        await answer(page([row('there', 1)]))
        expect(held()).toEqual(['here'])
    })

    it('says a first read failed, then lists on a retry', async () => {
        readPage.mockRejectedValueOnce(new Error('timeout'))
        store().open(SCOPE)
        await settle()
        expect(store()).toMatchObject({ failed: true, rows: null })
        readPage.mockResolvedValueOnce(page([row('quote', 1)]))
        await store().reload()
        expect(store().failed).toBe(false)
        expect(held()).toEqual(['quote'])
    })

    it('adds the older pages, and keeps the list when one fails', async () => {
        readPage.mockResolvedValueOnce(page([row('new', 9)], at(9)))
        store().open(SCOPE)
        await settle()
        readPage.mockRejectedValueOnce(new Error('timeout'))
        await store().loadOlder()
        expect(store()).toMatchObject({ olderFailed: true, loadingOlder: false })
        expect(held()).toEqual(['new'])
        readPage.mockResolvedValueOnce(page([row('new', 9), row('old', 1)]))
        await store().loadOlder()
        expect(readPage).toHaveBeenLastCalledWith({}, SCOPE, { routines: false, before: at(9) })
        expect(held()).toEqual(['new', 'old'])
        expect(store().before).toBeNull()
    })

    it('ends the list on a page that does not move back', async () => {
        readPage.mockResolvedValue(page([row('same', 9)], at(9)))
        store().open(SCOPE)
        await settle()
        await store().loadOlder()
        expect(store().before).toBeNull()
    })

    it('reads an unseen run past the pages once, and again with every reload', async () => {
        await opened(row('quote', 5))
        readById.mockResolvedValue([row('old-run', 1)])
        await store().readMissing(['quote', 'old-run'])
        await store().readMissing(['quote', 'old-run'])
        expect(readById.mock.calls.filter(([, , ids]) => ids.length > 0)).toEqual([[{}, SCOPE, ['old-run']]])
        expect(held()).toEqual(['old-run', 'quote'])
        readPage.mockResolvedValueOnce(page([row('quote', 5)]))
        await store().reload()
        expect(held()).toEqual(['old-run', 'quote'])
    })

    it('pins at once, and keeps the pins the hub answers', async () => {
        await opened(row('quote', 1))
        savePin.mockResolvedValueOnce({ ok: true, pins: ['elsewhere', 'quote'] })
        const pinning = store().setPinned('quote', true)
        expect(store().pins).toEqual(['quote'])
        expect(await pinning).toBeNull()
        expect(store().pins).toEqual(['elsewhere', 'quote'])
        expect(savePin).toHaveBeenLastCalledWith({ pin: 'quote', pinned: true })
    })

    it('puts the pins back when the hub refuses, or never answers', async () => {
        readPage.mockResolvedValueOnce(page([row('quote', 1)], null, ['invoice', 'quote']))
        store().open(SCOPE)
        await settle()
        savePin.mockResolvedValueOnce({ ok: false, error: 'full', code: 'conversationPinsFull', params: { max: 50 } })
        expect(await store().setPinned('fresh', true)).toMatchObject({ code: 'conversationPinsFull' })
        expect(store().pins).toEqual(['invoice', 'quote'])
        savePin.mockRejectedValueOnce(new Error('offline'))
        expect(await store().setPinned('invoice', false)).toMatchObject({ code: 'setConversationPinFailed' })
        expect(store().pins).toEqual(['invoice', 'quote'])
    })

    it('keeps a pin made while the list was being read again', async () => {
        await opened(row('quote', 1))
        const answer = pendingPage()
        void store().reload()
        savePin.mockResolvedValueOnce({ ok: true, pins: ['quote'] })
        await store().setPinned('quote', true)
        await answer(page([row('quote', 1)]))
        expect(store().pins).toEqual(['quote'])
    })
})
