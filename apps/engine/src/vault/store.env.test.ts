import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-env-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { beforeAll, describe, expect, it } = await import('vitest')
const { migrate } = await import('../db/migrate.js')
const { createVaultItem, updateVaultItemEnv } = await import('./store.js')

beforeAll(async () => {
    await migrate()
})

// RER-1677: the scheme of an `Authorization: ${VAR}` header lives in the variable, and the hub never reads it.
describe('replacing a key that keeps its scheme', () => {
    const replacements = [
        ['Bearer old', 'new', 'Bearer new'],
        ['Token old', ' new ', 'Token new'],
        ['old', 'new', 'new'],
        ['Bearer old', 'Basic xyz', 'Basic xyz'],
    ]
    it.each(replacements)('writes %j replaced by %j as %j', async (previous, pasted, stored) => {
        const { id } = await createVaultItem({ kind: 'secret', name: 'Key', env: { VAR: previous }, agentIds: [], createdBy: null })
        expect((await updateVaultItemEnv(id, { set: { VAR: pasted }, keepScheme: ['VAR'] })).env).toEqual({ VAR: stored })
    })

    it('writes a value as it is without keepScheme', async () => {
        const { id } = await createVaultItem({ kind: 'secret', name: 'Key', env: { VAR: 'Bearer old', OTHER: 'Bearer x' }, agentIds: [], createdBy: null })
        expect((await updateVaultItemEnv(id, { set: { VAR: 'new', OTHER: 'y' }, keepScheme: ['VAR'] })).env).toEqual({ VAR: 'Bearer new', OTHER: 'y' })
    })
})
