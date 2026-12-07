import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-availability-catalog-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.example.com'
process.env.RERUN_API_KEY = 'hub-key'

const { describe, expect, it, vi } = await import('vitest')
const hubAnswer = { models: { 'rerun-max': 'anthropic/claude-haiku-5.5', kimi: 'moonshotai/kimi-k2' }, catalog: [{ id: 'kimi', label: 'Kimi', contextWindow: 262_144 }] }
vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(hubAnswer))
const { RERUN_CONNECTION_ID } = await import('@rerun/contracts')
const { ensureRerunConnection } = await import('../connections/store.js')
const { writeBoxDefault } = await import('../connections/default.js')
const { boxDefaultModel } = await import('./availability.js')

describe("a box default on a model of the organization's catalogue", () => {
    // A box that just started has not asked the hub yet: the default waits for its answer rather than
    // falling to Balanced, which the agent cache would then keep.
    it('is kept on a box that has not read the catalogue yet', async () => {
        await ensureRerunConnection()
        await writeBoxDefault({ connectionId: RERUN_CONNECTION_ID, model: 'kimi' })

        const resolved = await boxDefaultModel()
        expect(resolved.connection?.id).toBe(RERUN_CONNECTION_ID)
        expect(resolved.model).toBe('kimi')
    })
})
