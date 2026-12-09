import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { assertAgentInWorkspace, visibleAgentIds, workspaceActor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { showPublished } from './publish'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/access')>()),
    assertAgentInWorkspace: vi.fn(),
    visibleAgentIds: vi.fn(async () => 'all'),
}))

const SLUG = 'command-center-k3m9xqw7pt'
const row = (slug: string, title: string, contentType: string, agentId = 'agent-ops') => ({
    slug,
    agent_id: agentId,
    source_path: `sites/${slug}`,
    kind: contentType === 'text/html' ? 'site' : 'file',
    content_type: contentType,
    size: 10,
    title,
    access: 'workspace',
    requested_access: null,
    invited: [],
    password_hash: null,
    thumbnail_key: null,
    created_at: '2026-12-01',
    updated_at: '2026-12-01',
})
const ROWS = [row(SLUG, 'Command center', 'text/html'), row('q3-report-a1b2c3d4e5', 'Q3 report', 'application/pdf')]

function slugAsked(calls: readonly SupabaseCall[]): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === 'slug')?.args[1]
}

// A coworker brings back a page already published, its own or another coworker's.
describe('showPublished', () => {
    const MEMBER = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'member', boxScope: 'all' } as const

    beforeEach(() => {
        vi.stubEnv('PUBLISH_HOST', 'rerun.site')
        withServiceRole(
            fakeSupabase((table, calls) => {
                if (table !== 'published_files') return undefined
                const slug = slugAsked(calls)
                return slug === undefined ? { data: ROWS } : { data: ROWS.find(listed => listed.slug === slug) ?? null }
            }),
        )
    })
    afterEach(() => vi.unstubAllEnvs())

    it('finds a page by its slug, its address, or its address without https://', async () => {
        for (const asked of [SLUG, `https://${SLUG}.rerun.site/tasks`, `${SLUG}.rerun.site`]) {
            await expect(showPublished(workspaceActor(7), asked)).resolves.toMatchObject({ status: 'shown', slug: SLUG, title: 'Command center' })
        }
    })

    it('names the pages of the workspace when the slug is unknown, never another file', async () => {
        const miss = showPublished(workspaceActor(7), 'command-centre')

        await expect(miss).rejects.toThrow(`"Command center" (${SLUG})`)
        await expect(miss).rejects.not.toThrow('Q3 report')
    })

    it('shows a member no page of a Box they do not reach', async () => {
        vi.mocked(assertAgentInWorkspace).mockRejectedValueOnce(new AuthorizationError())

        await expect(showPublished(MEMBER, SLUG)).rejects.toThrow(AuthorizationError)
        expect(assertAgentInWorkspace).toHaveBeenCalledWith('agent-ops', 'use', MEMBER)
    })

    it('lists only the pages the member reaches', async () => {
        vi.mocked(visibleAgentIds).mockResolvedValueOnce(new Set(['agent-sales']))

        await expect(showPublished(MEMBER, 'nothing-here')).rejects.toThrow('publish the page first')
    })
})
