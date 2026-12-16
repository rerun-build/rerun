import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
    backups: { backups: [] as Array<{ connectionId: string; model: string }>, rerunCreditLastResort: false },
    latched: new Set<string>(),
    budgetLatched: false,
    connections: new Map<string, { id: string; usable: boolean; provider: string }>(),
    resetsAt: null as string | null,
}))

vi.mock('../connections/backups.js', () => ({ readBoxBackups: async () => state.backups }))
vi.mock('../connections/plan-limits.js', () => ({
    isPlanLimitLatched: (id: string) => state.latched.has(id),
    spentPlanWindow: () => (state.resetsAt ? { resetsAt: state.resetsAt } : null),
}))
vi.mock('../runtime/budget-latch.js', () => ({ isBudgetLatched: () => state.budgetLatched }))
vi.mock('../connections/registry.js', () => ({
    findConnection: async (id: string) => {
        const c = state.connections.get(id)
        return c ? { id: c.id, config: { provider: c.provider, name: c.id } } : null
    },
}))
vi.mock('./availability.js', () => ({
    isUsable: (connection: { id: string }) => state.connections.get(connection.id)?.usable ?? false,
    defaultModelOf: () => 'rerun-max',
    resolveRunModel: async () => null,
}))

const { hasBackups, pickBackup, switchOpeningTurn, switchedTo, triedModelKey } = await import('./backups.js')
const { forgetCredentialRejected, recordCredentialRejected } = await import('../connections/credential-rejections.js')

function connect(id: string, usable = true, provider = 'claude') {
    state.connections.set(id, { id, usable, provider })
}

const run = (id: string, model: string) => ({ connection: { id, config: { name: id } }, provider: 'claude', model }) as never

describe('pickBackup', () => {
    it('takes the first usable backup in order, past the tried, the latched and the unusable', async () => {
        for (const id of ['tried', 'latched', 'broken', 'ok', 'later']) connect(id, id !== 'broken')
        state.latched = new Set(['latched'])
        state.backups = { backups: ['tried', 'latched', 'broken', 'ok', 'later'].map(connectionId => ({ connectionId, model: 'm' })), rerunCreditLastResort: false }

        expect(await pickBackup(new Set(['tried']), null)).toMatchObject({ connection: { id: 'ok' }, model: 'm' })
    })

    it('skips a backup whose provider turned its key away, until it is renewed', async () => {
        for (const id of ['refused', 'ok']) connect(id)
        state.latched = new Set()
        state.backups = { backups: ['refused', 'ok'].map(connectionId => ({ connectionId, model: 'm' })), rerunCreditLastResort: false }

        recordCredentialRejected('refused')
        expect(await pickBackup(new Set(), null)).toMatchObject({ connection: { id: 'ok' } })

        forgetCredentialRejected('refused')
        expect(await pickBackup(new Set(), null)).toMatchObject({ connection: { id: 'refused' } })
    })

    it('falls back on the Rerun credit only when it is switched on and the budget is not spent', async () => {
        connect('rerun', true, 'rerun')
        state.latched = new Set()
        state.backups = { backups: [], rerunCreditLastResort: false }
        expect(await pickBackup(new Set(), null)).toBeNull()

        state.backups = { backups: [], rerunCreditLastResort: true }
        expect(await pickBackup(new Set(), null)).toMatchObject({ connection: { id: 'rerun' }, model: 'rerun-max' })

        state.budgetLatched = true
        expect(await pickBackup(new Set(), null)).toBeNull()
        state.budgetLatched = false
    })
})

describe('pickBackup after a model failed', () => {
    it('takes another model of the same key, past the pairs the run already tried', async () => {
        connect('key', true, 'openrouter')
        connect('other', true, 'openrouter')
        state.latched = new Set()
        state.backups = {
            backups: [
                { connectionId: 'key', model: 'free-a' },
                { connectionId: 'key', model: 'free-b' },
                { connectionId: 'other', model: 'free-c' },
            ],
            rerunCreditLastResort: false,
        }

        expect(await pickBackup(new Set(['key']), null, new Set([triedModelKey('key', 'free-a')]))).toMatchObject({ connection: { id: 'key' }, model: 'free-b' })
        expect(await pickBackup(new Set(['key']), null, new Set(['free-a', 'free-b'].map(model => triedModelKey('key', model))))).toMatchObject({ connection: { id: 'other' } })
        expect(await pickBackup(new Set(['key']), null)).toMatchObject({ connection: { id: 'other' } })
    })

    it('still skips a key at its limit, and never spends the Rerun credit on a model that failed', async () => {
        connect('key', true, 'openrouter')
        connect('other', true, 'openrouter')
        connect('rerun', true, 'rerun')
        state.latched = new Set(['key'])
        state.backups = { backups: [{ connectionId: 'key', model: 'free-b' }, { connectionId: 'other', model: 'free-c' }], rerunCreditLastResort: true }

        expect(await pickBackup(new Set(), null, new Set())).toMatchObject({ connection: { id: 'other' } })
        expect(await pickBackup(new Set(), null, new Set([triedModelKey('other', 'free-c')]))).toBeNull()
        expect(await pickBackup(new Set(['other']), null)).toMatchObject({ connection: { id: 'rerun' } })
        state.latched = new Set()
    })
})

describe('a coworker with its own chain', () => {
    it('moves along its own chain rather than the box one', async () => {
        for (const id of ['box', 'own']) connect(id)
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'box', model: 'luna' }], rerunCreditLastResort: false }

        expect(await pickBackup(new Set(), [{ connectionId: 'own', model: 'sol' }])).toMatchObject({ connection: { id: 'own' }, model: 'sol' })
        expect(await pickBackup(new Set(), null)).toMatchObject({ connection: { id: 'box' }, model: 'luna' })
    })

    it('takes no box backup when it chose none, but still the Rerun credit the box switched on', async () => {
        connect('box')
        connect('rerun', true, 'rerun')
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'box', model: 'luna' }], rerunCreditLastResort: false }
        expect(await pickBackup(new Set(), [])).toBeNull()
        expect(await hasBackups([])).toBe(false)

        state.backups = { backups: [{ connectionId: 'box', model: 'luna' }], rerunCreditLastResort: true }
        expect(await pickBackup(new Set(), [])).toMatchObject({ connection: { id: 'rerun' } })
        expect(await hasBackups([])).toBe(true)
    })
})

describe('switchOpeningTurn', () => {
    const primary = run('claude', 'opus')
    const backup = run('codex', 'gpt-6-sol')

    it('announces a turn sent to a backup, with the reset of the plan that ran out', () => {
        state.resetsAt = '2026-11-18T15:40:00.000Z'
        expect(switchOpeningTurn(primary, backup, null, true)).toMatchObject({ kind: 'switch', from: { connectionId: 'claude' }, to: { connectionId: 'codex' }, resetsAt: '2026-11-18T15:40:00.000Z' })
    })

    it('says nothing again while the conversation stays on the same backup', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, backup, last, true)).toBeUndefined()
    })

    it('says it is back once the subscription it left serves the turn again', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, primary, last, false)).toMatchObject({ kind: 'back', from: { connectionId: 'codex' }, to: { connectionId: 'claude' } })
        expect(switchOpeningTurn(primary, primary, { ...last, kind: 'back' }, false)).toBeUndefined()
        expect(switchOpeningTurn(primary, primary, null, false)).toBeUndefined()
    })

    it('writes a move after a model that failed with its reason, and no reset time', () => {
        expect(switchedTo(primary, backup, 'error')).toMatchObject({ kind: 'switch', reason: 'error', resetsAt: null })
    })

    it('says nothing while the subscription it left is still out and no backup is free', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, primary, last, true)).toBeUndefined()
    })
})
