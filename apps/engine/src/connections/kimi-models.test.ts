import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-models-'))
const { writeFakeKimi } = await import('./__fixtures__/fake-kimi.js')
const fake = writeFakeKimi(mkdtempSync(resolve(tmpdir(), 'rerun-fake-kimi-models-')))
process.env.RERUN_KIMI_PATH = fake.path

const { afterAll, describe, expect, it } = await import('vitest')
const { cliServesModel, connectionConfigSchema } = await import('@rerun/contracts')
const { refreshKimiModels } = await import('./kimi-models.js')
const { kimiModelsOf } = await import('./kimi-account.js')
const { readCliModels, recordRefusedModel } = await import('./cli-models.js')
const { stopAllAcpHosts } = await import('../agents/acp/cli-host.js')

const connection = { id: 'kimi-models', config: connectionConfigSchema.parse({ name: 'Kimi', provider: 'kimi', createdAt: new Date().toISOString() }), env: { KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1' } }

afterAll(() => stopAllAcpHosts())

describe('the models of a Kimi account', () => {
    it('are the ones its session lists, the retiring K3 left out', () => {
        const session = { sessionId: 's', configOptions: [{ id: 'model', category: 'model', options: ['kimi-for-coding', 'k3', 'k3-256k', 'k3.1-pro'].map(id => ({ value: `kimi-code/${id}` })) }] }
        expect(kimiModelsOf(session)).toEqual(['kimi/kimi-for-coding', 'kimi/k3.1-pro'])
        expect(kimiModelsOf({ sessionId: 's' })).toEqual([])
    })

    it('are read off a session opened and deleted at once, and gate what the connection runs', async () => {
        fake.set({})
        await refreshKimiModels(connection)
        const reading = readCliModels('kimi-models')
        expect(reading?.models).toEqual(['kimi/kimi-for-coding', 'kimi/kimi-for-coding-highspeed', 'kimi/k3.1-pro', 'kimi/k3.1-pro-highspeed'])
        expect(fake.received().filter(message => message.method === 'session/prompt')).toHaveLength(0)
        expect(fake.received().filter(message => message.method === 'session/delete')).toHaveLength(1)
        expect(cliServesModel('kimi', reading, 'kimi/k3.1-pro')).toBe(true)
        expect(cliServesModel('kimi', reading, 'kimi/k3')).toBe(false)
    })

    it('leave out for a while a model the tier refused', () => {
        recordRefusedModel('kimi-models', 'kimi/k3.1-pro-highspeed')
        expect(readCliModels('kimi-models')?.models).not.toContain('kimi/k3.1-pro-highspeed')
    })
})
