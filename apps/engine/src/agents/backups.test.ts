import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
    backups: { backups: [] as Array<{ connectionId: string; model: string }>, rerunCreditLastResort: false },
    latched: new Set<string>(),
    budgetLatched: false,
    connections: new Map<string, { id: string; usable: boolean; provider: string }>(),
    resetsAt: null as string | null,
    asked: null as unknown,
    credits: true,
}))

vi.mock('../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../brand/brand.js')>()), boxHasCredits: () => state.credits }))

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
    resolveRunModel: async () => state.asked,
}))

const { hasBackups, pickBackup, servedRunModel, switchOpeningTurn, switchedTo, triedModelKey } = await import('./backups.js')
const { forgetCredentialRejected, recordCredentialRejected, SIGNED_OUT_RETRY_MS } = await import('../connections/credential-rejections.js')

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

    it('never falls back on the Rerun credit where the organization closed it', async () => {
        connect('rerun')
        state.latched = new Set()
        state.budgetLatched = false
        state.backups = { backups: [], rerunCreditLastResort: true }
        expect(await pickBackup(new Set(), null)).not.toBeNull()
        state.credits = false
        expect(await pickBackup(new Set(), null)).toBeNull()
        expect(await hasBackups(null)).toBe(false)
        state.credits = true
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

        expect(await pickBackup(new Set(['key']), null, { triedModels: new Set([triedModelKey('key', 'free-a')]) })).toMatchObject({ connection: { id: 'key' }, model: 'free-b' })
        expect(await pickBackup(new Set(['key']), null, { triedModels: new Set(['free-a', 'free-b'].map(model => triedModelKey('key', model))) })).toMatchObject({ connection: { id: 'other' } })
        expect(await pickBackup(new Set(['key']), null)).toMatchObject({ connection: { id: 'other' } })
    })

    it('still skips a key at its limit, and never spends the Rerun credit on a model that failed', async () => {
        connect('key', true, 'openrouter')
        connect('other', true, 'openrouter')
        connect('rerun', true, 'rerun')
        state.latched = new Set(['key'])
        state.backups = { backups: [{ connectionId: 'key', model: 'free-b' }, { connectionId: 'other', model: 'free-c' }], rerunCreditLastResort: true }

        expect(await pickBackup(new Set(), null, { triedModels: new Set() })).toMatchObject({ connection: { id: 'other' } })
        expect(await pickBackup(new Set(), null, { triedModels: new Set([triedModelKey('other', 'free-c')]) })).toBeNull()
        expect(await pickBackup(new Set(['other']), null)).toMatchObject({ connection: { id: 'rerun' } })
        state.latched = new Set()
    })
})

describe('pickBackup after an account was signed out', () => {
    const signedOut = { triedModels: new Set<string>(), credit: true, sameModelAs: run('claude-a', 'opus') }

    it('keeps the model on another connection of the same provider before the order of the chain', async () => {
        connect('claude-a')
        connect('codex', true, 'codex')
        connect('claude-b')
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'codex', model: 'gpt-6-sol' }, { connectionId: 'claude-b', model: 'sonnet' }], rerunCreditLastResort: false }
        recordCredentialRejected('claude-a')

        expect(await pickBackup(new Set(['claude-a']), null, signedOut)).toMatchObject({ connection: { id: 'claude-b' }, model: 'opus' })
        expect(await pickBackup(new Set(['claude-a']), null, { ...signedOut, triedModels: new Set([triedModelKey('claude-b', 'opus')]) })).toMatchObject({ connection: { id: 'codex' }, model: 'gpt-6-sol' })
        forgetCredentialRejected('claude-a')
    })

    it('follows the chain when no connection of the same provider is free, then the Rerun credit', async () => {
        connect('claude-a')
        connect('claude-b')
        connect('codex', true, 'codex')
        connect('rerun', true, 'rerun')
        state.latched = new Set(['claude-b'])
        state.backups = { backups: [{ connectionId: 'claude-b', model: 'opus' }, { connectionId: 'codex', model: 'gpt-6-sol' }], rerunCreditLastResort: true }

        expect(await pickBackup(new Set(['claude-a']), null, signedOut)).toMatchObject({ connection: { id: 'codex' } })
        expect(await pickBackup(new Set(['claude-a']), null, { ...signedOut, triedModels: new Set([triedModelKey('codex', 'gpt-6-sol')]) })).toMatchObject({ connection: { id: 'rerun' } })
        state.latched = new Set()
    })
})

describe('servedRunModel', () => {
    const agent = { config: { backups: null } } as never

    it('serves a run on the backup while the account it asked for is signed out, on its own model', async () => {
        connect('claude-a')
        connect('claude-b')
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'claude-b', model: 'sonnet' }], rerunCreditLastResort: false }
        state.asked = run('claude-a', 'opus')
        recordCredentialRejected('claude-a')

        expect(await servedRunModel(agent)).toMatchObject({ served: { connection: { id: 'claude-b' }, model: 'opus' }, askedOut: 'signedOut' })

        forgetCredentialRejected('claude-a')
        expect(await servedRunModel(agent)).toMatchObject({ served: { connection: { id: 'claude-a' } }, askedOut: null })
    })

    // RER-1500 review: no run went back to a signed-out account while a backup answered, so an account
    // that signed in again outside Rerun stayed on the backup until the engine restarted.
    it('lets one run try a signed-out account again once the retry delay is over', async () => {
        connect('claude-a')
        connect('claude-b')
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'claude-b', model: 'sonnet' }], rerunCreditLastResort: false }
        state.asked = run('claude-a', 'opus')
        const rejectedAt = Date.now() - SIGNED_OUT_RETRY_MS
        recordCredentialRejected('claude-a', rejectedAt + 1000)

        expect(await servedRunModel(agent, undefined, { retry: true })).toMatchObject({ served: { connection: { id: 'claude-b' } } })

        recordCredentialRejected('claude-a', rejectedAt)
        expect(await servedRunModel(agent)).toMatchObject({ served: { connection: { id: 'claude-b' } } })
        expect(await servedRunModel(agent, undefined, { retry: true })).toMatchObject({ served: { connection: { id: 'claude-a' } }, askedOut: 'signedOut' })
        expect(await servedRunModel(agent, undefined, { retry: true })).toMatchObject({ served: { connection: { id: 'claude-b' } } })
        forgetCredentialRejected('claude-a')
    })

    it('never tries a suspended account again until it signs in, even once a run was refused for something else', async () => {
        connect('agy')
        connect('claude-b')
        state.latched = new Set()
        state.backups = { backups: [{ connectionId: 'claude-b', model: 'sonnet' }], rerunCreditLastResort: false }
        state.asked = run('agy', 'agy/gemini-4-hydrogen')
        const rejectedAt = Date.now() - SIGNED_OUT_RETRY_MS
        recordCredentialRejected('agy', rejectedAt, { suspended: true })
        recordCredentialRejected('agy', rejectedAt)

        expect(await servedRunModel(agent, undefined, { retry: true })).toMatchObject({ served: { connection: { id: 'claude-b' } }, askedOut: 'signedOut' })

        forgetCredentialRejected('agy')
        expect(await servedRunModel(agent, undefined, { retry: true })).toMatchObject({ served: { connection: { id: 'agy' } }, askedOut: null })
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
        expect(switchOpeningTurn(primary, backup, null, 'limit')).toMatchObject({ kind: 'switch', from: { connectionId: 'claude' }, to: { connectionId: 'codex' }, resetsAt: '2026-11-18T15:40:00.000Z' })
    })

    it('says nothing again while the conversation stays on the same backup', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, backup, last, 'limit')).toBeUndefined()
    })

    it('says it is back once the subscription it left serves the turn again', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, primary, last, null)).toMatchObject({ kind: 'back', from: { connectionId: 'codex' }, to: { connectionId: 'claude' } })
        expect(switchOpeningTurn(primary, primary, { ...last, kind: 'back' }, null)).toBeUndefined()
        expect(switchOpeningTurn(primary, primary, null, null)).toBeUndefined()
    })

    it('writes a move after a model that failed with its reason, and no reset time', () => {
        expect(switchedTo(primary, backup, 'error')).toMatchObject({ kind: 'switch', reason: 'error', resetsAt: null })
    })

    it('says nothing while the subscription it left is still out and no backup is free', () => {
        const last = switchedTo(primary, backup)
        expect(switchOpeningTurn(primary, primary, last, 'limit')).toBeUndefined()
    })

    it('writes a move off a signed-out account with its reason, and the line back once it signs in again', () => {
        const last = switchedTo(primary, backup, 'signedOut')
        expect(last).toMatchObject({ kind: 'switch', reason: 'signedOut', resetsAt: null })
        expect(switchOpeningTurn(primary, backup, null, 'signedOut')).toMatchObject({ kind: 'switch', reason: 'signedOut' })
        expect(switchOpeningTurn(primary, primary, last, null)).toMatchObject({ kind: 'back', reason: 'signedOut', to: { connectionId: 'claude' } })
    })

    it('says a suspended account was suspended, under the reason the installed apps know', () => {
        recordCredentialRejected('claude', Date.now(), { suspended: true })
        expect(switchedTo(primary, backup, 'signedOut')).toMatchObject({ kind: 'switch', reason: 'signedOut', suspended: true })
        expect(switchedTo(primary, backup, 'error')).not.toHaveProperty('suspended')
        forgetCredentialRejected('claude')
        expect(switchedTo(primary, backup, 'signedOut')).not.toHaveProperty('suspended')
    })

    it('says nothing again when the backup of a signed-out account serves another model the turn asked for', () => {
        const sameAccount = run('claude-b', 'opus')
        const last = switchedTo(primary, sameAccount, 'signedOut')
        expect(switchOpeningTurn(run('claude', 'sonnet'), run('claude-b', 'sonnet'), last, 'signedOut')).toBeUndefined()
        expect(switchOpeningTurn(run('claude', 'sonnet'), run('claude-b', 'sonnet'), switchedTo(primary, sameAccount), 'limit')).toMatchObject({ kind: 'switch' })
    })
})
