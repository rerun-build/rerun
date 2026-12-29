import { describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { fakeSupabase } from '@/test/supabase-fake'
import { completeForemanInstall, handForemanInstall, readAnswers, saveFirstName, writeAnswers } from './profile'

vi.mock('@/app/api/_services/naming.service', () => ({ ensureWorkspaceNamed: vi.fn() }))

function context(db: ReturnType<typeof fakeSupabase>): WorkspaceContext {
    return { userId: 'member-2', userEmail: null, userLocale: null, authUser: {} as WorkspaceContext['authUser'], workspace: { id: 7 } as WorkspaceContext['workspace'], role: 'admin', boxScope: 'all', supabase: db.client }
}

describe('foreman profile', () => {
    it('reads the answers of the workspace, whoever asks', async () => {
        const db = fakeSupabase(table => (table === 'workspace_onboarding' ? { data: { answers: { company_name: 'Acme' } } } : undefined))

        await expect(readAnswers(context(db))).resolves.toEqual({ company_name: 'Acme' })
        expect(db.chainsOn('users')).toEqual([])
        expect(db.chainsOn('workspace_onboarding')[0]).toContainEqual(expect.objectContaining({ method: 'eq', args: ['workspace_id', 7] }))
    })

    it('writes the answers on the workspace and leaves the person alone', async () => {
        const db = fakeSupabase()

        await writeAnswers(context(db), { company_name: 'Acme' }, false)

        expect(db.writes('workspace_onboarding')).toEqual([expect.objectContaining({ method: 'upsert', payload: expect.objectContaining({ workspace_id: 7, answers: { company_name: 'Acme' } }) })])
        expect(db.writes('workspaces')).toEqual([])
        expect(db.writes('users')).toEqual([])
    })

    it('stamps the workspace onboarded once, never over an earlier date', async () => {
        const db = fakeSupabase()

        await writeAnswers(context(db), {}, true)

        const [stamp] = db.writes('workspaces')
        expect(stamp.payload).toEqual({ onboarded_at: expect.any(String) })
        expect(stamp.filters).toEqual(
            expect.arrayContaining([expect.objectContaining({ method: 'eq', args: ['id', 7] }), expect.objectContaining({ method: 'is', args: ['onboarded_at', null] })]),
        )
    })

    it('saves a first name without writing back what the token still holds', async () => {
        const updateUserById = vi.fn().mockResolvedValue({ error: null })
        const ctx = { ...context(fakeSupabase()), authUser: { user_metadata: { locale: 'en', picture: 'old.png' } }, supabase: { auth: { admin: { updateUserById } } } } as unknown as WorkspaceContext

        await saveFirstName(ctx, 'Ada')

        expect(updateUserById).toHaveBeenCalledWith('member-2', { user_metadata: { first_name: 'Ada', full_name: 'Ada' } })
    })
})

describe("the Chief of Staff's install instructions (RER-1580)", () => {
    it('wait in the workspace, its first words owed, beside what it already knew', async () => {
        const db = fakeSupabase(table => (table === 'workspace_onboarding' ? { data: { answers: { company_name: 'Acme', foreman: { name: 'Max' } } } } : undefined))

        await handForemanInstall(context(db), { prompt: 'Ask A or B.', templateId: 'template-1' })

        expect(db.writes('workspace_onboarding')[0].payload).toMatchObject({ answers: { company_name: 'Acme', onboarding: { greetPending: true }, foreman: { name: 'Max', setup: { prompt: 'Ask A or B.', templateId: 'template-1', completedAt: null } } } })
    })

    it("owe no first words to someone already talking to the Chief of Staff, the organization's team aside", async () => {
        const workspace = (sessions: number) =>
            fakeSupabase(table => {
                if (table === 'workspace_onboarding') return { data: { answers: {} } }
                if (table === 'agents') return { data: { id: 'foreman-row' } }
                if (table === 'workspace_members') return { data: [{ user_id: 'staff-1' }] }
                if (table === 'sessions') return { count: sessions }
                return undefined
            })

        const talking = workspace(1)
        await handForemanInstall(context(talking), { prompt: 'Ask A or B.', templateId: 'template-1' })
        expect(talking.writes('workspace_onboarding')[0].payload).toMatchObject({ answers: { foreman: { setup: { prompt: 'Ask A or B.', completedAt: null } } } })
        expect((talking.writes('workspace_onboarding')[0].payload as { answers: { onboarding?: unknown } }).answers.onboarding).toBeUndefined()
        expect(talking.chainsOn('sessions')[0]).toContainEqual(expect.objectContaining({ method: 'not', args: ['owner_user_id', 'in', expect.stringContaining('staff-1')] }))

        const onlyStaff = workspace(0)
        await handForemanInstall(context(onlyStaff), { prompt: 'Ask A or B.', templateId: 'template-1' })
        expect(onlyStaff.writes('workspace_onboarding')[0].payload).toMatchObject({ answers: { onboarding: { greetPending: true } } })
    })

    it('are done once, and never done again', async () => {
        const owed = fakeSupabase(table => (table === 'workspace_onboarding' ? { data: { answers: { foreman: { setup: { prompt: 'Ask A or B.', templateId: 't', completedAt: null } } } } } : undefined))
        await expect(completeForemanInstall(context(owed))).resolves.toBe(true)
        expect(owed.writes('workspace_onboarding')[0].payload).toMatchObject({ answers: { foreman: { setup: { completedAt: expect.any(String) } } } })

        const done = fakeSupabase(table => (table === 'workspace_onboarding' ? { data: { answers: { foreman: { setup: { prompt: 'Ask A or B.', templateId: 't', completedAt: '2026-12-29' } } } } } : undefined))
        await expect(completeForemanInstall(context(done))).resolves.toBe(false)
        expect(done.writes('workspace_onboarding')).toEqual([])
    })
})
