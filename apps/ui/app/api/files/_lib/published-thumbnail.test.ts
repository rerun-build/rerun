import { beforeEach, describe, expect, it, vi } from 'vitest'

import { requireLightSessionActor } from '@/app/api/_auth/access'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { readInPassing } from '@/lib/published/source'
import { assertPublishedLinkInReach } from '@/lib/services/publish'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { readPublishedThumbnail } from './published-thumbnail'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', () => ({ requireLightSessionActor: vi.fn() }))
vi.mock('@/lib/published/source', () => ({ readInPassing: vi.fn() }))
vi.mock('@/lib/services/publish', () => ({ assertPublishedLinkInReach: vi.fn() }))

const MEMBER = { kind: 'user', userId: 'user-1', workspaceId: 7 }
const LINK = { workspace_id: 7, agent_id: 'agent-ops', stored_on: 'machine', thumbnail_key: 'demo/1/thumb.png' }
const read = () => readPublishedThumbnail(new URL('https://hub.test/api/files/raw?scope=published-thumbnail&slug=demo&v=1'))
const withLink = (link: object | null) => withServiceRole(fakeSupabase(() => ({ data: link })))

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireLightSessionActor).mockResolvedValue(MEMBER as never)
    vi.mocked(readInPassing).mockResolvedValue(Buffer.from('png'))
})

describe('the thumbnail of a published link', () => {
    it('is given to who may see the link, looked up in their own workspace', async () => {
        const db = withLink(LINK)
        const response = await read()

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('image/png')
        expect(response.headers.get('Cache-Control')).toMatch(/^private/)
        expect(readInPassing).toHaveBeenCalledWith(LINK, 'demo/1/thumb.png')
        expect(db.calls).toContainEqual({ table: 'published_files', method: 'eq', args: ['workspace_id', 7] })
    })

    it('answers 404 for a link of a Box the member does not reach, and reads nothing', async () => {
        withLink(LINK)
        vi.mocked(assertPublishedLinkInReach).mockRejectedValueOnce(new AuthorizationError())

        expect((await read()).status).toBe(404)
        expect(readInPassing).not.toHaveBeenCalled()
    })

    it('answers 401 without a session, so the mobile app refreshes its token', async () => {
        vi.mocked(requireLightSessionActor).mockRejectedValueOnce(new UnauthenticatedError())

        expect((await read()).status).toBe(401)
    })

    it('is not kept in a cache when the machine does not answer', async () => {
        withLink(LINK)
        vi.mocked(readInPassing).mockResolvedValue(null)
        const response = await read()

        expect(response.status).toBe(404)
        expect(response.headers.get('Cache-Control')).toBe('no-store')
    })
})
