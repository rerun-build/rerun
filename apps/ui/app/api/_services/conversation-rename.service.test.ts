// Must stay the first import: it registers the mocks the modules imported below are bound to.
import './conversation.harness'
import { assertSessionInWorkspace } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renameSession } from './conversation-rename.service'

describe('renameSession', () => {
    beforeEach(() => vi.clearAllMocks())

    function sessions(renamed: { id: string }[] = [{ id: 'session-1' }]) {
        const db = fakeSupabase(() => ({ data: renamed }))
        withServiceRole(db)
        vi.mocked(assertSessionInWorkspace).mockResolvedValue({ id: 'session-1', agent_id: 'a', engine_session_id: 'engine-1', engine_agent_id: 'engine-agent', updated_at: '2026-11-19T08:00:00Z', owner_user_id: null, archived_at: null })
        return db
    }

    it('writes the name without the spaces around it, on a thread only', async () => {
        const db = sessions()

        expect(await renameSession('session-1', '  Pipeline, week 46  ')).toBe(true)

        const [write] = db.writes('sessions')
        expect(write.payload).toEqual({ title: 'Pipeline, week 46' })
        expect(write.filters.map(call => call.args)).toEqual([['id', 'session-1'], ['kind', 'thread'], ['id']])
    })

    it('cuts a name longer than a title can be', async () => {
        const db = sessions()

        await renameSession('session-1', 'x'.repeat(200))

        expect(db.writes('sessions')[0].payload).toEqual({ title: 'x'.repeat(80) })
    })

    it('drops an emoji the cut would split, rather than half of it', async () => {
        const db = sessions()

        await renameSession('session-1', `${'x'.repeat(79)}😀 tail`)

        expect(db.writes('sessions')[0].payload).toEqual({ title: 'x'.repeat(79) })
    })

    it('refuses a blank name before reading anything', async () => {
        const db = sessions()

        expect(await renameSession('session-1', '   ')).toBe(false)

        expect(assertSessionInWorkspace).not.toHaveBeenCalled()
        expect(db.writes('sessions')).toEqual([])
    })

    it('says no when the row is General, which the write leaves untouched', async () => {
        sessions([])

        expect(await renameSession('session-1', 'Mine')).toBe(false)
    })

    it('throws when the write fails, rather than answering as General would', async () => {
        sessions()
        withServiceRole(fakeSupabase(() => ({ data: null, error: { message: 'connection lost' } })))

        await expect(renameSession('session-1', 'Mine')).rejects.toThrow('connection lost')
    })

    it('holds an API key to the conversations of its member', async () => {
        sessions()
        const actor = { kind: 'user', userId: 'ada', workspaceId: 7, role: 'member', boxScope: 'all' } as const

        await renameSession('session-1', 'Mine', actor)

        expect(assertSessionInWorkspace).toHaveBeenCalledWith('session-1', actor)
    })

    it('writes nothing on a conversation the caller does not reach', async () => {
        const db = sessions()
        vi.mocked(assertSessionInWorkspace).mockRejectedValue(new AuthorizationError('sessionNotFound'))

        await expect(renameSession('foreign-session', 'Mine')).rejects.toBeInstanceOf(AuthorizationError)

        expect(db.writes('sessions')).toEqual([])
    })
})
