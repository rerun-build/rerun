import { beforeEach, describe, expect, it, vi } from 'vitest'

import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/workspace-engine.service', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_services/workspace-engine.service')>()),
    authenticateEngineToken: vi.fn(async () => ({ workspaceId: 7 })),
}))

const { POST } = await import('./route')

const manifestOf = (slug: string) => ({ slug, name: slug, authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: slug, authConfigId: 'ac_1' } }] })

function post(slug: string, method: string): Promise<Response> {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method })
    return POST(new Request(`https://rerun.test/api/mcp/composio/${slug}`, { method: 'POST', headers: { 'x-rerun-key': 'k' }, body }), { params: Promise.resolve({ slug }) })
}

// RER-2016: at the top of the hour every engine dials its apps at once, and each request of each dial read
// the manifest again from a database that was already late.
describe('the manifest of a hosted app', () => {
    const catalog = new Map<string, { manifest: unknown; enabled: boolean }>()
    let db: FakeSupabase

    beforeEach(() => {
        catalog.clear()
        db = withServiceRole(fakeSupabase(table => (table === 'services' ? { data: catalog.values().next().value ?? null } : undefined)))
    })

    it('is read once for the dials of a minute', async () => {
        catalog.set('googlesheets', { manifest: manifestOf('googlesheets'), enabled: true })
        const dials = await Promise.all([post('googlesheets', 'initialize'), post('googlesheets', 'initialize')])
        expect(dials.map(response => response.status)).toEqual([200, 200])
        expect((await post('googlesheets', 'notifications/initialized')).status).toBe(202)
        expect(db.chainsOn('services')).toHaveLength(1)
    })

    it('is read again after an app was not found', async () => {
        expect((await post('googledocs', 'initialize')).status).toBe(404)
        catalog.set('googledocs', { manifest: manifestOf('googledocs'), enabled: true })
        expect((await post('googledocs', 'initialize')).status).toBe(200)
        expect(db.chainsOn('services')).toHaveLength(2)
    })

    it('is read again after a read that threw', async () => {
        catalog.set('googleslides', { manifest: { slug: 'googleslides' }, enabled: true })
        await expect(post('googleslides', 'initialize')).rejects.toThrow()
        catalog.set('googleslides', { manifest: manifestOf('googleslides'), enabled: true })
        expect((await post('googleslides', 'initialize')).status).toBe(200)
    })
})
