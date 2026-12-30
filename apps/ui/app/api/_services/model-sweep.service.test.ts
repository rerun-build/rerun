import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver, type SupabaseCall } from '@/test/supabase-fake'

const engine = vi.hoisted(() => ({ listConnections: vi.fn(), supportsModelCatalog: vi.fn(), patchConnection: vi.fn(), retireModels: vi.fn() }))

vi.mock('@/lib/engine/client', () => engine)
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: async (id: number) => ({ conn: { id } }) }))
vi.mock('@rerun/cloud/model-watch', () => ({ reportModelRetirements: vi.fn() }))
vi.mock('./model-discovery.service', () => ({ readAiModels: async () => [], writeAiModels: vi.fn() }))

const { sweepModels } = await import('./model-sweep.service')

const connection = (provider: string, connected = true) => ({ id: provider, provider, connected, models: [], extraModels: [], cliModels: null })

const kept = (calls: SupabaseCall[]) => calls.filter(call => call.table === 'workspace_ai_providers' && call.method === 'upsert').map(call => call.args[0])

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => void vi.clearAllMocks())

describe('sweepModels', () => {
    it('keeps the providers each workspace is connected to, on an engine too old for the sweep too', async () => {
        engine.supportsModelCatalog.mockResolvedValue(false)
        engine.listConnections.mockResolvedValue({ connections: [connection('claude'), connection('antigravity'), connection('antigravity'), connection('openai', false)] })
        const db = fakeSupabase(tableResolver({ engine_pool: [{ id: 'box', status: 'claimed', claimed_by_workspace_id: 7 }] }))
        expect(await sweepModels(db.client)).toMatchObject({ engines: 0, failed: 0 })
        expect(kept(db.calls)).toEqual([expect.objectContaining({ workspace_id: 7, providers: ['antigravity', 'claude'] })])
    })

    it('leaves the last reading of an engine that does not answer', async () => {
        engine.listConnections.mockRejectedValue(new Error('unreachable'))
        const db = fakeSupabase(tableResolver({ engine_pool: [{ id: 'box', status: 'claimed', claimed_by_workspace_id: 7 }] }))
        expect(await sweepModels(db.client)).toMatchObject({ failed: 1 })
        expect(kept(db.calls)).toEqual([])
    })
})
