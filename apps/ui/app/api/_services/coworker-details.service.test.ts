import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { normalizeNotificationPrefs } from '@/lib/notifications/prefs'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({
    assertAgentAccess: vi.fn(),
    resolveAgentTarget: vi.fn(),
    renameAgent: vi.fn(),
    setAgentLook: vi.fn(),
    deleteAgent: vi.fn(),
    patchNotificationPrefs: vi.fn(),
    readNotificationPrefs: vi.fn(),
    listSchedules: vi.fn(),
    listTriggers: vi.fn(),
    updateSchedule: vi.fn(),
    updateTrigger: vi.fn(),
    getSchedule: vi.fn(),
    getTrigger: vi.fn(),
    deleteSchedule: vi.fn(),
    deleteTrigger: vi.fn(),
    supportsScheduleRename: vi.fn(async () => true),
    listFiles: vi.fn(),
    recipientLocale: vi.fn(),
    assertContextFeature: vi.fn(),
}))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), assertAgentAccess: mocks.assertAgentAccess }))
vi.mock('@/app/api/_services/agent.service', () => ({ renameAgent: mocks.renameAgent, setAgentLook: mocks.setAgentLook, deleteAgent: mocks.deleteAgent }))
vi.mock('@/app/api/_services/notification-prefs.service', () => ({ patchNotificationPrefs: mocks.patchNotificationPrefs, readNotificationPrefs: mocks.readNotificationPrefs }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
// The setup's open guards, with the one these tests close: incoming webhooks.
vi.mock('@/lib/workspace/features.server', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/workspace/features.server')>()),
    featuresForActor: async () => (await import('@rerun/contracts')).DEFAULT_WORKSPACE_SETTINGS.features,
    assertContextFeature: mocks.assertContextFeature,
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: mocks.recipientLocale }))
vi.mock('@/lib/engine/client', () => ({ listFiles: mocks.listFiles, listSchedules: mocks.listSchedules, listTriggers: mocks.listTriggers, updateSchedule: mocks.updateSchedule, updateTrigger: mocks.updateTrigger, getSchedule: mocks.getSchedule, getTrigger: mocks.getTrigger, deleteSchedule: mocks.deleteSchedule, deleteTrigger: mocks.deleteTrigger, supportsScheduleRename: mocks.supportsScheduleRename }))

const { AccessDeniedError } = await import('@/app/api/_auth/access')
const { AuthorizationError } = await import('@/app/api/_auth/ownership')
const { FeatureUnavailableError } = await import('@/lib/workspace/features.server')
const { deleteCoworker, deleteCoworkerRoutine, getCoworkerRoutine, listCoworkerFiles, listCoworkerRoutines, readCoworkerNotifications, setCoworkerNotifications, updateCoworker, updateCoworkerRoutine } = await import('./coworker-details.service')

const ctx = { userId: 'u1', role: 'member', boxScope: 'all', workspace: { id: 7 }, supabase: {} } as unknown as WorkspaceContext
const actor = { kind: 'user', userId: 'u1', workspaceId: 7, role: 'member', boxScope: 'all' }

// What the caller reaches on the coworker's Box: `none` stands for a coworker of another workspace,
// of a Box closed to them, or one that is gone.
function rowsAre({ access = 'manage', prefs = null }: { access?: 'none' | 'use' | 'manage'; prefs?: unknown }) {
    mocks.assertAgentAccess.mockImplementation(async (_agentId: string, need: 'use' | 'manage') => {
        if (access === 'none') throw new AuthorizationError('coworkerNotFound')
        if (need === 'manage' && access !== 'manage') throw new AccessDeniedError()
        return { actor, access, agent: { workspace_id: 7, space_id: 'box', engine_agent_id: 'eng-1' } }
    })
    mocks.readNotificationPrefs.mockResolvedValue(normalizeNotificationPrefs(prefs))
}

const storedPrefs = (coworkers: Record<string, unknown>) => ({ version: 2, scope: 'mine', toast: true, sound: true, email: true, coworkers, tasks: {}, categories: { billing: true, product: true } })

describe('coworker details', () => {
    beforeEach(() => {
        Object.values(mocks).forEach(mock => mock.mockReset())
        withServiceRole(fakeSupabase())
        mocks.resolveAgentTarget.mockResolvedValue({ conn: { host: 'box' }, engineAgentId: 'eng-1' })
        mocks.recipientLocale.mockResolvedValue('en')
        rowsAre({})
    })

    it('renames and deletes only a coworker whose Box the caller manages', async () => {
        await updateCoworker(ctx, 'a1', { name: 'Scout' })
        await deleteCoworker(ctx, 'a1')
        expect(mocks.renameAgent).toHaveBeenCalledWith('a1', 'Scout')
        expect(mocks.deleteAgent).toHaveBeenCalledWith('a1')
        expect(mocks.assertAgentAccess).toHaveBeenCalledWith('a1', 'manage', actor)

        rowsAre({ access: 'use' })
        await expect(updateCoworker(ctx, 'a2', { name: 'X' })).rejects.toBeInstanceOf(AccessDeniedError)
        await expect(deleteCoworker(ctx, 'a2')).rejects.toBeInstanceOf(AccessDeniedError)
        rowsAre({ access: 'none' })
        await expect(deleteCoworker(ctx, 'gone')).rejects.toMatchObject({ name: 'AuthorizationError' })
        expect(mocks.renameAgent).toHaveBeenCalledTimes(1)
        expect(mocks.deleteAgent).toHaveBeenCalledTimes(1)
    })

    it('changes only what is sent: the look alone, or the look taken back', async () => {
        const look = { eyes: 'googly', mouth: 'smile', color: '#7a2cf5' } as const
        await updateCoworker(ctx, 'a1', { look })
        await updateCoworker(ctx, 'a1', { look: null })
        expect(mocks.setAgentLook.mock.calls).toEqual([
            ['a1', look],
            ['a1', null],
        ])
        expect(mocks.renameAgent).not.toHaveBeenCalled()

        rowsAre({ access: 'use' })
        await expect(updateCoworker(ctx, 'a2', { look })).rejects.toBeInstanceOf(AccessDeniedError)
        expect(mocks.setAgentLook).toHaveBeenCalledTimes(2)
    })

    it('lists schedules then triggers, with the cron in words and no prompt', async () => {
        mocks.listSchedules.mockResolvedValue([
            { slug: 'digest', name: 'Daily digest', enabled: true, cron: '0 9 * * *', runAt: null, timezone: 'Europe/Paris', body: 'secret prompt' },
            { slug: 'once', name: 'Reminder', enabled: false, cron: null, runAt: '2026-11-01T08:00:00.000Z', timezone: null, body: '' },
        ])
        mocks.listTriggers.mockResolvedValue([{ slug: 'stripe', name: 'Stripe webhook', enabled: true, body: 'x' }])

        const { routines } = await listCoworkerRoutines(ctx, 'a1')

        expect(routines).toEqual([
            { kind: 'schedule', slug: 'digest', name: 'Daily digest', enabled: true, cronLabel: expect.stringMatching(/^Every day at 9:00\sAM$/), runAt: null, timezone: 'Europe/Paris' },
            { kind: 'schedule', slug: 'once', name: 'Reminder', enabled: false, cronLabel: null, runAt: '2026-11-01T08:00:00.000Z', timezone: null },
            { kind: 'trigger', slug: 'stripe', name: 'Stripe webhook', enabled: true, cronLabel: null, runAt: null, timezone: null, addon: null, messages: null },
        ])
        expect(mocks.recipientLocale).toHaveBeenCalledWith(ctx.supabase, 'u1', 7)

        mocks.recipientLocale.mockResolvedValueOnce('fr')
        expect((await listCoworkerRoutines(ctx, 'a1')).routines[0].cronLabel).toBe('Tous les jours à 9:00')
    })

    it('words a routine as the web does, days and counts declined', async () => {
        const crons = ['0 9 * * *', '*/3 * * * *', '30 8 * * 1-5', '0 10 * * 1']
        mocks.listSchedules.mockResolvedValue(crons.map((cron, i) => ({ slug: `r${i}`, name: `r${i}`, enabled: true, cron, runAt: null, timezone: 'Europe/Prague', body: '' })))
        mocks.listTriggers.mockResolvedValue([])
        mocks.recipientLocale.mockResolvedValueOnce('cs')

        expect((await listCoworkerRoutines(ctx, 'a1')).routines.map(routine => routine.cronLabel)).toEqual(['Každý den v 9:00', 'Každé 3 minuty', 'Ve všední dny v 8:30', 'Každý týden, pondělí v 10:00'])
    })

    it('puts a routine of every other week in words for the phone', async () => {
        mocks.listSchedules.mockResolvedValue([{ slug: 'fortnight', name: 'Fortnight', enabled: true, cron: '0 9 * * 1', runAt: null, timezone: 'Europe/Paris', everyWeeks: 2, weeksFrom: '2026-12-07', body: '' }])
        mocks.listTriggers.mockResolvedValue([])
        mocks.recipientLocale.mockResolvedValueOnce('en')

        expect((await listCoworkerRoutines(ctx, 'a1')).routines[0].cronLabel).toMatch(/^Every other Monday at 9:00\sAM$/)
    })

    it('switches a schedule or a trigger with nothing but its enabled flag', async () => {
        mocks.updateSchedule.mockResolvedValue({ name: 'Digest' })
        mocks.getTrigger.mockResolvedValue({ slug: 'stripe', messages: null })
        mocks.updateTrigger.mockResolvedValue({ name: 'Stripe' })
        await updateCoworkerRoutine(ctx, 'a1', 'schedule', 'digest', { enabled: false })
        await updateCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe', { enabled: true })
        expect(mocks.updateSchedule).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', 'digest', { enabled: false })
        expect(mocks.updateTrigger).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', 'stripe', { enabled: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('a1', 'coworkers.edit', actor)
    })

    // RER-1297: the phone edits a routine's name, its rhythm and what it does, and deletes it.
    it('reads one routine as the phone edits it, a script without its command', async () => {
        mocks.getSchedule.mockResolvedValue({ slug: 'digest', name: 'Digest', enabled: true, cron: '0 9 * * *', runAt: null, timezone: 'Europe/Paris', everyWeeks: null, body: 'Sum up my inbox.', kind: 'instruction' })
        mocks.recipientLocale.mockResolvedValueOnce('en')
        expect(await getCoworkerRoutine(ctx, 'a1', 'schedule', 'digest')).toMatchObject({ kind: 'schedule', slug: 'digest', cron: '0 9 * * *', body: 'Sum up my inbox.', script: false, canRename: true })
        mocks.getSchedule.mockResolvedValue({ slug: 'backup', name: 'Backup', enabled: true, cron: '0 3 * * *', runAt: null, timezone: null, body: 'rsync -a', kind: 'script' })
        expect(await getCoworkerRoutine(ctx, 'a1', 'schedule', 'backup')).toMatchObject({ body: '', script: true })
    })

    it('writes the name, the cron and the instructions of a schedule', async () => {
        mocks.getSchedule.mockResolvedValue({ kind: 'instruction' })
        mocks.updateSchedule.mockResolvedValue({ name: 'Morning digest' })
        await updateCoworkerRoutine(ctx, 'a1', 'schedule', 'digest', { name: 'Morning digest', cron: '30 8 * * 1-5', body: 'Sum up.' })
        expect(mocks.updateSchedule).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', 'digest', { name: 'Morning digest', cron: '30 8 * * 1-5', body: 'Sum up.' })
    })

    it('refuses to rewrite a script, a cron on a trigger, and a rename an older box drops', async () => {
        mocks.getSchedule.mockResolvedValue({ kind: 'script' })
        await expect(updateCoworkerRoutine(ctx, 'a1', 'schedule', 'backup', { body: 'rm -rf /' })).rejects.toMatchObject({ status: 400 })
        await expect(updateCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe', { cron: '0 9 * * *' })).rejects.toMatchObject({ status: 400 })
        mocks.updateSchedule.mockResolvedValue({ name: 'Digest' })
        await expect(updateCoworkerRoutine(ctx, 'a1', 'schedule', 'digest', { name: 'Morning digest' })).rejects.toMatchObject({ status: 409 })
    })

    it('deletes a schedule or a trigger with the edit permission', async () => {
        await deleteCoworkerRoutine(ctx, 'a1', 'schedule', 'digest')
        await deleteCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe')
        expect(mocks.deleteSchedule).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', 'digest')
        expect(mocks.deleteTrigger).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', 'stripe')
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('a1', 'coworkers.edit', actor)
    })

    // RER-1706: an organization closes Routines and Incoming webhooks each on its own, as on the web.
    const closing = (closed: 'routines' | 'triggers' | 'both') => mocks.assertContextFeature.mockImplementation(async (_ctx: unknown, feature: string) => {
        if (closed === 'both' || closed === feature) throw new FeatureUnavailableError()
    })

    it('leaves the triggers out, and refuses them, while the organization closed incoming webhooks', async () => {
        closing('triggers')
        mocks.listSchedules.mockResolvedValue([{ slug: 'digest', name: 'Daily digest', enabled: true, cron: null, runAt: null, timezone: null, body: '' }])
        mocks.listTriggers.mockResolvedValue([{ slug: 'stripe', name: 'Stripe webhook', enabled: true, body: 'x' }])

        expect((await listCoworkerRoutines(ctx, 'a1')).routines.map(routine => routine.kind)).toEqual(['schedule'])
        expect(mocks.listTriggers).not.toHaveBeenCalled()
        await expect(getCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe')).rejects.toBeInstanceOf(FeatureUnavailableError)
        await expect(updateCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe', { enabled: true })).rejects.toBeInstanceOf(FeatureUnavailableError)
        await expect(deleteCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe')).rejects.toBeInstanceOf(FeatureUnavailableError)
        expect([mocks.getTrigger, mocks.updateTrigger, mocks.deleteTrigger].map(mock => mock.mock.calls.length)).toEqual([0, 0, 0])
        mocks.updateSchedule.mockResolvedValue({ name: 'Daily digest' })
        await updateCoworkerRoutine(ctx, 'a1', 'schedule', 'digest', { enabled: false })
        expect(mocks.updateSchedule).toHaveBeenCalledOnce()
    })

    it('keeps the triggers, and only them, while the organization closed the routines', async () => {
        closing('routines')
        mocks.listSchedules.mockResolvedValue([{ slug: 'digest', name: 'Daily digest', enabled: true, cron: null, runAt: null, timezone: null, body: '' }])
        mocks.listTriggers.mockResolvedValue([{ slug: 'stripe', name: 'Stripe webhook', enabled: true, body: 'x' }])

        expect((await listCoworkerRoutines(ctx, 'a1')).routines.map(routine => routine.kind)).toEqual(['trigger'])
        expect(mocks.listSchedules).not.toHaveBeenCalled()
        await expect(getCoworkerRoutine(ctx, 'a1', 'schedule', 'digest')).rejects.toBeInstanceOf(FeatureUnavailableError)
        await expect(deleteCoworkerRoutine(ctx, 'a1', 'schedule', 'digest')).rejects.toBeInstanceOf(FeatureUnavailableError)
        mocks.getTrigger.mockResolvedValue({ slug: 'stripe', messages: null })
        mocks.updateTrigger.mockResolvedValue({ name: 'Stripe webhook' })
        await updateCoworkerRoutine(ctx, 'a1', 'trigger', 'stripe', { enabled: false })
        expect(mocks.updateTrigger).toHaveBeenCalledOnce()
    })

    it('refuses the list once both are closed', async () => {
        closing('both')
        await expect(listCoworkerRoutines(ctx, 'a1')).rejects.toBeInstanceOf(FeatureUnavailableError)
        expect(mocks.resolveAgentTarget).not.toHaveBeenCalled()
    })

    it('reads the routines, skills and files at the use level', async () => {
        mocks.listSchedules.mockResolvedValue([])
        mocks.listTriggers.mockResolvedValue([])
        await listCoworkerRoutines(ctx, 'a1')
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('a1', 'use', actor)
    })

    it('reads the default rule for a coworker the caller never set', async () => {
        expect(await readCoworkerNotifications(ctx, 'a1')).toEqual({ mode: 'default' })
    })

    it('mutes a coworker and keeps following its scheduled tasks', async () => {
        rowsAre({ prefs: storedPrefs({ a1: { mode: 'everything', follow: true }, other: { mode: 'muted' } }) })

        await setCoworkerNotifications(ctx, 'a1', 'muted')

        expect(mocks.patchNotificationPrefs).toHaveBeenCalledWith('u1', 7, { coworkers: { a1: { mode: 'muted', follow: true } } })
    })

    it('lets a member who only uses the Box set their own notifications for its coworker', async () => {
        rowsAre({ access: 'use' })
        await setCoworkerNotifications(ctx, 'a1', 'muted')
        expect(mocks.patchNotificationPrefs).toHaveBeenCalled()
    })

    it('never touches the rules of a coworker outside the caller reach', async () => {
        rowsAre({ access: 'none' })
        await expect(setCoworkerNotifications(ctx, 'a2', 'muted')).rejects.toMatchObject({ name: 'AuthorizationError' })
        await expect(readCoworkerNotifications(ctx, 'a2')).rejects.toMatchObject({ name: 'AuthorizationError' })
        expect(mocks.patchNotificationPrefs).not.toHaveBeenCalled()
    })

    it('walks the folders into one list, newest first, images apart, hidden and dependency folders left out', async () => {
        const tree: Record<string, object[]> = {
            '.': [
                { name: 'reports', type: 'dir', size: 0 },
                { name: 'node_modules', type: 'dir', size: 0 },
                { name: '.rerun', type: 'dir', size: 0 },
                { name: '.env', type: 'file', size: 10 },
                { name: 'leads.csv', type: 'file', size: 2048, modifiedAt: '2026-10-20T10:00:00.000Z' },
            ],
            reports: [{ name: 'chart.PNG', type: 'file', size: 9000, modifiedAt: '2026-10-22T10:00:00.000Z' }],
        }
        mocks.listFiles.mockImplementation(async (_conn: unknown, base: string, path: string) => {
            expect(base).toBe('/agents/eng-1/files')
            return tree[path] ?? []
        })

        expect(await listCoworkerFiles(ctx, 'a1')).toEqual({
            files: [
                { path: 'reports/chart.PNG', name: 'chart.PNG', size: 9000, modifiedAt: '2026-10-22T10:00:00.000Z', kind: 'media' },
                { path: 'leads.csv', name: 'leads.csv', size: 2048, modifiedAt: '2026-10-20T10:00:00.000Z', kind: 'doc' },
            ],
            truncated: false,
        })
        expect(mocks.listFiles).toHaveBeenCalledTimes(2)
    })

    it('stops walking a deep or wide folder and says the list is partial', async () => {
        mocks.listFiles.mockImplementation(async () => Array.from({ length: 30 }, (_, i) => ({ name: `d${i}`, type: 'dir', size: 0 })))
        const result = await listCoworkerFiles(ctx, 'a1')
        expect(result.truncated).toBe(true)
        expect(mocks.listFiles.mock.calls.length).toBeLessThanOrEqual(40)
    })
})
