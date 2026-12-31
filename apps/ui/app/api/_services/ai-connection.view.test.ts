import { RERUN_BRAND, RERUN_CONNECTION_ID, RERUN_MODELS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { BoxConnection } from '@/lib/engine/types'

type EngineClient = typeof import('@/lib/engine/client')

const engine = vi.hoisted(() => ({ listConnections: vi.fn(), supportsOpencode: vi.fn(async () => true), supportsGrok: vi.fn(async () => true), supportsCustomProvider: vi.fn(async () => true) }))

vi.mock('@/lib/brand/server', () => ({ getBrand: async () => RERUN_BRAND }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: vi.fn(async () => 'en') }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn(async () => ({ conn: { host: 'box' } })), getWorkspaceConnection: vi.fn(), ensureWorkspaceEngine: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<EngineClient>()), ...engine }))
// Rerun Cloud's credit, whatever the build resolves @rerun/cloud/billing to.
vi.mock('@rerun/cloud/billing', async () => ({
    ...(await vi.importActual<object>('@/cloud-oss/billing')),
    BILLING_ENABLED: true,
    rerunCreditTotalMicros: (await vi.importActual<typeof import('@/ee/lib/billing/plans')>('@/ee/lib/billing/plans')).rerunCreditTotalMicros,
}))

const { readAiConnectionsView } = await import('./ai-connection.service')

const source = (patch: Partial<BoxConnection>): BoxConnection => ({
    id: 'c1',
    name: 'Claude',
    provider: 'claude',
    models: ['claude-opus-5'],
    extraModels: [],
    createdAt: '2026-11-29T18:49:57.188Z',
    connected: true,
    credentialRejected: false,
    planLimits: null,
    cliModels: null,
    providerModels: null,
    discoveredModels: null,
    customHeaders: [],
    ...patch,
})

const rerun = source({ id: RERUN_CONNECTION_ID, name: 'Rerun', provider: 'rerun', models: [RERUN_MODELS.balanced] })
const contextOf = (workspace: object) => ({ userId: 'u1', supabase: {}, workspace: { id: 7, subscription_status: 'active', organization_id: null, ...workspace } }) as unknown as WorkspaceContext

describe('the AI providers the app lists', () => {
    beforeEach(() => {
        engine.listConnections.mockReset().mockResolvedValue({ connections: [rerun, source({})], default: { connectionId: 'c1', model: 'claude-opus-5' }, backups: { backups: [], rerunCreditLastResort: false } })
    })

    // A build in the stores would read the Rerun row as "Credits used up" or as "Ready" (RER-498).
    it('leaves Rerun out for a plan that carries no Rerun credit', async () => {
        const view = await readAiConnectionsView(contextOf({ plan: 'lifetime', rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 0 }))
        expect(view.connections.map(connection => connection.id)).toEqual(['c1'])
        expect(view.connections[0].status).toBe('connected')
    })

    it('lists Rerun first while the workspace holds some credit', async () => {
        const view = await readAiConnectionsView(contextOf({ rerun_budget_micros: 10_000_000, rerun_used_micros: 2_500_000, rerun_topup_micros: 0 }))
        expect(view.connections.map(connection => connection.id)).toEqual([RERUN_CONNECTION_ID, 'c1'])
        expect(view.connections[0]).toMatchObject({ status: 'connected', summary: "25% of this month's credits used" })
    })
})

describe('the retry setting of a custom endpoint (RER-1514)', () => {
    it('is read on a custom endpoint, empty fields standing for the defaults', async () => {
        const custom = source({ id: 'c2', name: 'Local', provider: 'custom', models: ['llama'], baseUrl: 'https://llm.example.com/v1', retryAttempts: 10, retryLater: true })
        engine.listConnections.mockReset().mockResolvedValue({ connections: [custom, source({})], default: { connectionId: 'c1', model: 'claude-opus-5' }, backups: { backups: [], rerunCreditLastResort: false } })

        const view = await readAiConnectionsView(contextOf({ plan: 'lifetime', rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 0 }))

        expect(view.connections.find(connection => connection.id === 'c2')?.retry).toEqual({ attempts: 10, delaySeconds: null, later: true })
        expect(view.connections.find(connection => connection.id === 'c1')).not.toHaveProperty('retry')
    })
})

describe('a Claude account turned away', () => {
    const viewOf = async (patch: Partial<BoxConnection>) => {
        engine.listConnections.mockReset().mockResolvedValue({ connections: [source(patch)], default: { connectionId: 'c1', model: 'claude-opus-5' }, backups: { backups: [], rerunCreditLastResort: false } })
        return (await readAiConnectionsView(contextOf({ plan: 'lifetime', rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 0 }))).connections[0]
    }

    it('says its plan ended, under the status the builds already installed know', async () => {
        expect(await viewOf({ credentialRejected: true, planEnded: true })).toMatchObject({ status: 'reconnect', credentialOnFile: true, planEnded: true })
    })

    it('says nothing of the plan for a rejected sign-in, nor for one no longer on file', async () => {
        const rejected = await viewOf({ credentialRejected: true })
        expect(rejected.status).toBe('reconnect')
        expect(rejected).not.toHaveProperty('planEnded')
        const gone = await viewOf({ connected: false, credentialRejected: true, planEnded: true })
        expect(gone.status).toBe('reconnect')
        expect(gone).not.toHaveProperty('planEnded')
    })
})
