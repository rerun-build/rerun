import { describe, expect, it } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

import { readConversationsById, readWorkspaceConversations, type ConversationListScope } from './workspace-conversations'

const SCOPE: ConversationListScope = { coworkerIds: ['scout', 'writer'], foreman: { rowId: 'chief', ownerId: 'ada' } }

const at = (minute: number) => new Date(Date.UTC(2026, 10, 19, 8, minute)).toISOString()
const session = (id: string, agentId: string, minute: number, more: object = {}) => ({ id, agent_id: agentId, title: id, status: 'idle', source: 'dashboard', archived_at: null, updated_at: at(minute), ...more })

const readerOf = (sessions: object[]) => fakeSupabase(tableResolver({ sessions })).client
const idsOf = (rows: { id: string }[]) => rows.map(row => row.id)

describe('readWorkspaceConversations', () => {
    it('lists every coworker and the person’s own threads with the Chief of Staff, newest first', async () => {
        const supabase = readerOf([
            session('scout-old', 'scout', 1),
            session('writer-new', 'writer', 9),
            session('chief-mine', 'chief', 5, { owner_user_id: 'ada' }),
            session('chief-other', 'chief', 6, { owner_user_id: 'grace' }),
            session('archived', 'scout', 8, { archived_at: at(8) }),
            session('elsewhere', 'stranger', 7),
        ])
        const page = await readWorkspaceConversations(supabase, SCOPE, { routines: false })
        expect(idsOf(page.rows)).toEqual(['writer-new', 'chief-mine', 'scout-old'])
        expect(page.before).toBeNull()
    })

    it('leaves a busy routine out of the page, but for the runs that wait on someone, however old', async () => {
        const runs = Array.from({ length: 80 }, (_, index) => session(`run-${index}`, 'scout', 20 + (index % 30), { source: index % 2 ? 'schedule' : 'trigger' }))
        const supabase = readerOf([...runs, session('chat', 'writer', 10), session('asks', 'scout', 1, { source: 'schedule', status: 'awaiting_question' }), session('broke', 'scout', 2, { source: 'trigger', status: 'error' })])
        const page = await readWorkspaceConversations(supabase, SCOPE, { routines: false })
        expect(idsOf(page.rows)).toEqual(['chat', 'broke', 'asks'])
    })

    it('lists the runs too when asked for the routines', async () => {
        const supabase = readerOf([session('run', 'scout', 3, { source: 'schedule' }), session('chat', 'writer', 2)])
        expect(idsOf((await readWorkspaceConversations(supabase, SCOPE, { routines: true })).rows)).toEqual(['run', 'chat'])
    })

    it('goes through every conversation once, page after page, whoever they are with', async () => {
        const sessions = Array.from({ length: 23 }, (_, index) => session(`s${index}`, index % 3 ? 'scout' : 'chief', index, { owner_user_id: 'ada' }))
        const supabase = readerOf(sessions)
        const seen = new Set<string>()
        let before: string | undefined
        for (let reads = 0; reads < 10; reads++) {
            const page = await readWorkspaceConversations(supabase, SCOPE, { routines: false, before, limit: 5 })
            page.rows.forEach(row => seen.add(row.id))
            if (!page.before) break
            before = page.before
        }
        expect(seen.size).toBe(23)
    })

    it('reads what the person pinned with the first page alone, never another member’s thread', async () => {
        const pinned = '3f6c1d2e-4a5b-4c7d-8e9f-0a1b2c3d4e5f'
        const supabase = fakeSupabase(
            tableResolver({
                sessions: [session('new', 'scout', 9), session('next', 'scout', 8), session(pinned, 'writer', 1), session('theirs', 'chief', 2, { owner_user_id: 'grace' }), session('scout-general', 'scout', 1, { kind: 'general' }), session('writer-general', 'writer', 1, { kind: 'general' })],
                workspace_members: [
                    { workspace_id: 7, user_id: 'ada', pinned_conversations: [pinned, 'theirs', 'general:scout', 'general:stranger'] },
                    { workspace_id: 7, user_id: 'grace', pinned_conversations: ['general:writer'] },
                ],
            })
        ).client
        const pinOwner = { workspaceId: 7, userId: 'ada' }
        const page = await readWorkspaceConversations(supabase, SCOPE, { routines: false, limit: 1, pinOwner })
        expect(idsOf(page.rows).sort()).toEqual([pinned, 'new', 'scout-general'].sort())
        expect(page.pins).toEqual([pinned, 'theirs', 'general:scout', 'general:stranger'])
        expect((await readWorkspaceConversations(supabase, SCOPE, { routines: false, limit: 1, before: page.before!, pinOwner })).pins).toBeNull()
    })

    it('says it failed rather than answering an empty list', async () => {
        const { client } = fakeSupabase(() => ({ data: null, error: { message: 'timeout' } }))
        await expect(readWorkspaceConversations(client, SCOPE, { routines: false })).rejects.toMatchObject({ message: 'timeout' })
    })
})

describe('readConversationsById', () => {
    it('reads the ones asked for, never another member’s nor an archived one', async () => {
        const supabase = readerOf([session('mine', 'scout', 1), session('gone', 'scout', 2, { archived_at: at(3) }), session('theirs', 'chief', 3, { owner_user_id: 'grace' }), session('not-asked', 'scout', 4)])
        expect(idsOf(await readConversationsById(supabase, SCOPE, ['mine', 'gone', 'theirs']))).toEqual(['mine'])
    })

    it('reads nothing for no id', async () => {
        const db = fakeSupabase()
        expect(await readConversationsById(db.client, SCOPE, [])).toEqual([])
        expect(db.calls).toEqual([])
    })
})
