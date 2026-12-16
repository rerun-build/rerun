import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-usage-'))
const { writeFakeAgy } = await import('./__fixtures__/fake-agy.js')
const fake = writeFakeAgy(mkdtempSync(resolve(tmpdir(), 'rerun-fake-usage-')))
process.env.RERUN_AGY_PATH = fake.path

const { describe, expect, it } = await import('vitest')
const { connectionConfigSchema } = await import('@rerun/contracts')
const { antigravityPlanLimits, usageJsonOf } = await import('./agy-plan-limits.js')
const { forgetPlanLimits, readPlanLimits } = await import('./plan-limits.js')

const PRO = readFileSync(new URL('./__fixtures__/antigravity/usage-pro.json', import.meta.url), 'utf8')
const connection = { id: 'cnx-usage', config: connectionConfigSchema.parse({ name: 'Gemini', provider: 'antigravity', createdAt: new Date().toISOString() }), env: { ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'r' } }

describe('the plan limits of a Google AI plan', () => {
    it('reads them with the CLI of the connection', async () => {
        fake.set({ usage: `some log line\n${PRO}` })
        await antigravityPlanLimits.refresh(connection)
        expect(readPlanLimits(connection.id)?.windows).toHaveLength(4)
        forgetPlanLimits(connection.id)
    })

    it('keeps no reading of an answer it cannot read, or a command that failed', async () => {
        fake.set({ usage: 'not json' })
        await antigravityPlanLimits.refresh(connection)
        fake.set({ usage: PRO, usageExit: 1 })
        antigravityPlanLimits.forget(connection.id)
        await antigravityPlanLimits.refresh(connection)
        expect(readPlanLimits(connection.id)).toBeNull()
    })

    it('finds the JSON the command printed', () => {
        expect(usageJsonOf('noise\n{"a":1}')).toEqual({ a: 1 })
        expect(usageJsonOf('nothing')).toBeNull()
        expect(usageJsonOf('{broken')).toBeNull()
    })
})
