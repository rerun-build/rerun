// Must stay the first import: it registers the mocks the modules imported below are bound to.
import './conversation.harness'
import { visibleSpaceIds } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { createClient } from '@/supabase/server'
import { selectMany } from '@/supabase/supabase-helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listWorkspaceConversationOverview } from './conversation.service'

const ctx = { userId: 'admin', role: 'admin', boxScope: 'all', supabase: {}, workspace: { id: 7 } } as unknown as WorkspaceContext
const memberCtx = { ...ctx, userId: 'member', role: 'member' } as WorkspaceContext

type Preview = { agent_id: string; session_id: string | null; title: string | null; status: string | null; updated_at: string | null; last_message: string | null; last_message_from: string | null; last_message_at: string | null; last_message_author_id: string | null }

function preview(agentId: string, sessionId: string, updatedAt: string, status = 'idle', last: Partial<Preview> = {}): Preview {
    return { agent_id: agentId, session_id: sessionId, title: `${sessionId} title`, status, updated_at: updatedAt, last_message: null, last_message_from: null, last_message_at: null, last_message_author_id: null, ...last }
}

const quiet = (agentId: string): Preview => ({ agent_id: agentId, session_id: null, title: null, status: null, updated_at: null, last_message: null, last_message_from: null, last_message_at: null, last_message_author_id: null })

const rpc = vi.fn()

// The previews come from the caller's `coworker_previews`; selectMany answers in order: the agents, the
// conversations waiting on someone, the Generals, then the engine ids and sources of the latest conversations.
function answers(agents: { id: string }[], previews: Preview[], pending: { agent_id: string; status: string; id?: string; title?: string | null; updated_at?: string }[], generals: { id: string; agent_id: string }[] = []) {
    rpc.mockResolvedValueOnce({ data: previews, error: null })
    vi.mocked(createClient).mockResolvedValue({ rpc } as never)
    const details = previews.flatMap(row => (row.session_id ? [{ id: row.session_id, engine_session_id: `engine-${row.session_id}`, source: 'dashboard' }] : []))
    vi.mocked(selectMany)
        .mockResolvedValueOnce({ data: agents, error: null } as never)
        .mockResolvedValueOnce({ data: pending, error: null } as never)
        .mockResolvedValueOnce({ data: generals, error: null } as never)
        .mockResolvedValueOnce({ data: details, error: null } as never)
}

describe('listWorkspaceConversationOverview', () => {
    beforeEach(() => vi.clearAllMocks())

    it('keeps the latest conversation of each agent, read once per coworker', async () => {
        answers([{ id: 'a' }, { id: 'b' }], [preview('a', 's3', '2026-09-18T10:00:00Z'), preview('b', 's2', '2026-09-17T10:00:00Z')], [])

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => [row.agentId, row.latest?.id, row.latest?.engineSessionId])).toEqual([
            ['a', 's3', 'engine-s3'],
            ['b', 's2', 'engine-s2'],
        ])
        expect(rpc).toHaveBeenCalledWith('coworker_previews', { p_workspace_id: 7 })
        expect(vi.mocked(selectMany).mock.calls[3][3]).toEqual({ id: ['s3', 's2'] })
    })

    it('reports an agent nobody has talked to with a null latest', async () => {
        answers([{ id: 'a' }, { id: 'quiet' }], [preview('a', 's1', '2026-09-18T10:00:00Z'), quiet('quiet')], [])

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.find(row => row.agentId === 'quiet')).toEqual({ agentId: 'quiet', latest: null, pending: 0, needsYou: 0, stopped: 0, waiting: null, generalSessionId: null })
    })

    // The Home says "You:" to the member who wrote the last message, never to their teammates.
    it('carries the last thing said, marked as the caller\'s own only when they wrote it', async () => {
        answers(
            [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
            [
                preview('a', 's1', '2026-09-18T10:00:00Z', 'idle', { last_message: 'Send it', last_message_from: 'user', last_message_author_id: 'admin' }),
                preview('b', 's2', '2026-09-18T10:00:00Z', 'idle', { last_message: 'Send it', last_message_from: 'user', last_message_author_id: 'teammate' }),
                preview('c', 's3', '2026-09-18T10:00:00Z', 'idle', { last_message: 'Done, sent.', last_message_from: 'agent' }),
                preview('d', 's4', '2026-09-18T10:00:00Z'),
            ],
            []
        )

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => row.latest?.lastMessage)).toEqual([{ text: 'Send it', mine: true }, { text: 'Send it', mine: false }, { text: 'Done, sent.', mine: false }, null])
    })

    // The app opens a coworker on its General, whichever conversation moved last.
    it('names each coworker\'s General, read for the coworkers alone', async () => {
        answers([{ id: 'a' }, { id: 'b' }], [preview('a', 'thread-1', '2026-09-18T10:00:00Z'), quiet('b')], [], [{ id: 'general-a', agent_id: 'a' }])

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => [row.agentId, row.latest?.id ?? null, row.generalSessionId])).toEqual([
            ['a', 'thread-1', 'general-a'],
            ['b', null, null],
        ])
        expect(vi.mocked(selectMany).mock.calls[2][3]).toEqual({ agent_id: ['a', 'b'], kind: 'general' })
    })

    it('counts the pending conversations per agent', async () => {
        answers([{ id: 'a' }, { id: 'b' }], [preview('a', 's1', '2026-09-18T10:00:00Z', 'awaiting_question'), quiet('b')], [{ agent_id: 'a', status: 'awaiting_question' }, { agent_id: 'a', status: 'awaiting_approval' }, { agent_id: 'b', status: 'awaiting_ack' }])

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => row.pending)).toEqual([2, 1])
    })

    // RER-1112: the crew a phone shows outside the app leaves out a coworker that only left a heads-up.
    it('counts apart the conversations waiting on an answer, heads-ups left out, and the ones in error', async () => {
        answers([{ id: 'a' }, { id: 'b' }], [preview('a', 's1', '2026-09-18T10:00:00Z', 'awaiting_ack'), quiet('b')], [{ agent_id: 'a', status: 'awaiting_ack' }, { agent_id: 'a', status: 'error' }, { agent_id: 'b', status: 'awaiting_question' }, { agent_id: 'b', status: 'waiting_human' }])

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => [row.agentId, row.pending, row.needsYou, row.stopped])).toEqual([
            ['a', 1, 0, 1],
            ['b', 1, 2, 0],
        ])
        expect(vi.mocked(selectMany).mock.calls[1][2]).toEqual(['id', 'agent_id', 'status', 'title', 'updated_at'])
        expect(vi.mocked(selectMany).mock.calls[1][4]).toEqual({ column: 'updated_at', ascending: false })
    })

    // RER-1763: the crew names the conversation that waits, not the one that moved last.
    it('names the most recent conversation waiting on an answer, even when a newer one moved since', async () => {
        answers(
            [{ id: 'seo' }, { id: 'b' }],
            [preview('seo', 'from-email-marketer', '2026-12-25T15:45:00Z'), preview('b', 's2', '2026-12-25T10:00:00Z', 'awaiting_ack')],
            [
                { id: 'old-question', agent_id: 'seo', status: 'awaiting_question', title: 'Which domain?', updated_at: '2026-12-23T09:00:00Z' },
                { id: 'install', agent_id: 'seo', status: 'awaiting_connector', title: 'Install SEO Strategist', updated_at: '2026-12-24T11:27:07Z' },
                { id: 'broken', agent_id: 'seo', status: 'error', title: 'Crawl', updated_at: '2026-12-25T12:00:00Z' },
                { id: 's2', agent_id: 'b', status: 'awaiting_ack', title: 'Report ready', updated_at: '2026-12-25T10:00:00Z' },
            ]
        )

        const overview = await listWorkspaceConversationOverview(ctx)

        expect(overview.map(row => [row.agentId, row.latest?.id, row.waiting])).toEqual([
            ['seo', 'from-email-marketer', { id: 'install', title: 'Install SEO Strategist', updatedAt: '2026-12-24T11:27:07Z' }],
            ['b', 's2', null],
        ])
    })

    it('asks only for the agents of this workspace, and never touches a Box', async () => {
        answers([{ id: 'a' }], [preview('a', 's1', '2026-09-18T10:00:00Z')], [])

        await listWorkspaceConversationOverview(ctx)

        expect(vi.mocked(selectMany).mock.calls[0][3]).toEqual({ workspace_id: 7, kind: 'coworker' })
        expect(vi.mocked(selectMany).mock.calls[1][3]).toMatchObject({ agent_id: ['a'] })
    })

    it('leaves out the coworkers of a Box the member does not reach, without asking for their conversations', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValueOnce(new Set(['open']))
        answers([{ id: 'a', space_id: 'open' }, { id: 'hidden', space_id: 'closed' }] as never, [preview('a', 's1', '2026-09-18T10:00:00Z'), preview('hidden', 's9', '2026-09-19T10:00:00Z')], [])

        const overview = await listWorkspaceConversationOverview(memberCtx)

        expect(overview.map(row => row.agentId)).toEqual(['a'])
        expect(vi.mocked(selectMany).mock.calls[1][3]).toMatchObject({ agent_id: ['a'] })
        expect(vi.mocked(selectMany).mock.calls[3][3]).toEqual({ id: ['s1'] })
    })

    it('does not query anything else when the workspace has no agent', async () => {
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [], error: null } as never)

        expect(await listWorkspaceConversationOverview(ctx)).toEqual([])
        expect(selectMany).toHaveBeenCalledTimes(1)
        expect(rpc).not.toHaveBeenCalled()
    })
})
