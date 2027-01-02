import { setBestEffortReporter } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthorizationError } from '@/app/api/_auth/ownership'

const assertPermissionOnAgent = vi.hoisted(() => vi.fn())
const setMailLevel = vi.hoisted(() => vi.fn())

vi.mock('@/app/api/_auth/permissions', async importOriginal => ({ ...(await importOriginal<object>()), assertPermissionOnAgent }))
vi.mock('@/lib/apps/wake-triggers', async importOriginal => ({ ...(await importOriginal<object>()), setMailLevel }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))

const { saveAddon } = await import('./addon-changes.service')

const levels = ['foreman', 'nora', 'hugo', 'lea', 'sam', 'max'].map(coworkerId => ({ coworkerId, level: 'strict' as const }))
const set = () => setMailLevel.mock.calls.map(([, agent, level]) => [agent.id, level])

beforeEach(() => {
    vi.clearAllMocks()
    assertPermissionOnAgent.mockImplementation(async (id: string) => ({ agent: { id } }))
    setMailLevel.mockResolvedValue(undefined)
})

afterEach(() => setBestEffortReporter(null))

describe('the mail level of several coworkers', () => {
    it('is set on each, the Chief of Staff included, once the caller may change it', async () => {
        await saveAddon({ kind: 'mailLevels', levels })
        expect(assertPermissionOnAgent.mock.calls).toEqual(levels.map(({ coworkerId }) => [coworkerId, 'coworkers.edit']))
        expect(set()).toEqual(levels.map(({ coworkerId }) => [coworkerId, 'strict']))
    })

    it('skips the coworker the caller may not change, sets the others, then answers the refusal', async () => {
        assertPermissionOnAgent.mockImplementation(async (id: string) => {
            if (id === 'nora') throw new AuthorizationError('accountNotFound')
            return { agent: { id } }
        })
        await expect(saveAddon({ kind: 'mailLevels', levels })).rejects.toBeInstanceOf(AuthorizationError)
        expect(set().map(([id]) => id).sort()).toEqual(['foreman', 'hugo', 'lea', 'max', 'sam'])
    })

    it('goes on past a trigger the machine did not start', async () => {
        setMailLevel.mockRejectedValueOnce(new Error('machine off'))
        await expect(saveAddon({ kind: 'mailLevels', levels })).rejects.toThrow('machine off')
        expect(setMailLevel).toHaveBeenCalledTimes(levels.length)
    })

    it('reports the breakdown hidden behind the refusal it answers', async () => {
        const report = vi.fn()
        setBestEffortReporter(report)
        assertPermissionOnAgent.mockImplementation(async (id: string) => {
            if (id === 'foreman' || id === 'hugo') throw new AuthorizationError('accountNotFound')
            return { agent: { id } }
        })
        const machineOff = new Error('machine off')
        setMailLevel.mockImplementation(async (_client: unknown, agent: { id: string }) => {
            if (agent.id === 'nora') throw machineOff
        })
        await expect(saveAddon({ kind: 'mailLevels', levels })).rejects.toBeInstanceOf(AuthorizationError)
        expect(report.mock.calls).toEqual([[machineOff, 'addon mail levels', { coworkerId: 'nora' }]])
    })
})
