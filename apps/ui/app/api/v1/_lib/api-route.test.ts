import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hubEndpoint, hubErrorSchema } from '@rerun/contracts'
import { z } from 'zod'

import { endlessBody, streamedRequest } from '@/test/endless-body'

const mocks = vi.hoisted(() => ({ requireWorkspaceContext: vi.fn(), requirePermission: vi.fn(), recordBuildDay: vi.fn(), user: null as Record<string, unknown> | null }))

vi.mock('@/app/api/v1/_lib/build-days', () => ({ recordBuildDay: mocks.recordBuildDay }))

vi.mock('@/supabase/server', () => ({
    createClient: async () => ({
        auth: {
            getUser: async () => ({ data: { user: mocks.user } }),
            mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1' } }) },
        },
    }),
    getRequestAccessToken: async () => null,
}))

// The real error classes: AuthorizationError is an AppError, which the order of the checks has to know.
vi.mock('@/app/api/_auth/ownership', async () => {
    const { AuthorizationError, UnauthenticatedError } = await vi.importActual<typeof import('@/app/api/_auth/errors')>('@/app/api/_auth/errors')
    return {
        AuthorizationError,
        UnauthenticatedError,
        requireWorkspaceContext: mocks.requireWorkspaceContext,
    }
})

vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: mocks.requirePermission }))

const { apiRoute, ApiError } = await import('./api-route')
const { AuthorizationError, UnauthenticatedError } = await import('@/app/api/_auth/ownership')
const { AppError } = await import('@/lib/i18n/action-error')
const { AccessDeniedError } = await import('@/app/api/_auth/access')

const segment = { params: Promise.resolve({}) }

function post(body: string) {
    return new Request('https://app.rerun.build/api/v1/test', { method: 'POST', body })
}

describe('apiRoute', () => {
    beforeEach(() => {
        mocks.requireWorkspaceContext.mockReset()
        mocks.requireWorkspaceContext.mockResolvedValue({ userId: 'user-1' })
        mocks.requirePermission.mockReset()
        mocks.requirePermission.mockResolvedValue({ userId: 'user-1', role: 'admin' })
        mocks.user = null
    })

    it('answers 403 to a member whose role lacks the permission, without running it', async () => {
        mocks.requirePermission.mockRejectedValue(new AccessDeniedError('missingPermission'))
        const handler = vi.fn(async () => ({ ok: true }))
        const res = await apiRoute({ auth: { permission: 'ai.providers' } }, handler)(post(''), segment)
        expect(mocks.requirePermission).toHaveBeenCalledWith('ai.providers')
        expect(res.status).toBe(403)
        expect(handler).not.toHaveBeenCalled()
    })

    describe('a browser session', () => {
        beforeEach(() => {
            vi.spyOn(console, 'warn').mockImplementation(() => {})
        })
        afterEach(() => {
            vi.mocked(console.warn).mockRestore()
        })

        const SESSION_COOKIE = 'sb-x-auth-token=base64-session'
        const browserPost = (headers: Record<string, string>) =>
            new Request('https://app.rerun.build/api/v1/members/invites', { method: 'POST', headers: { cookie: SESSION_COOKIE, 'content-type': 'text/plain', ...headers }, body: JSON.stringify({ email: 'someone@example.com' }) })
        const inviteRoute = (handler: () => Promise<unknown>) => apiRoute({ auth: { permission: 'members.invite' }, body: z.object({ email: z.string() }) }, handler)

        it('refuses a write sent from another origin without reading the session nor running the route', async () => {
            const handler = vi.fn(async () => ({ inviteUrl: null }))
            const res = await inviteRoute(handler)(browserPost({ 'sec-fetch-site': 'same-site', origin: 'https://other.rerun.build' }), segment)
            expect(res.status).toBe(403)
            expect(mocks.requirePermission).not.toHaveBeenCalled()
            expect(mocks.requireWorkspaceContext).not.toHaveBeenCalled()
            expect(handler).not.toHaveBeenCalled()
        })

        it('runs the write the app itself sends', async () => {
            const handler = vi.fn(async () => ({ inviteUrl: null }))
            const res = await inviteRoute(handler)(browserPost({ 'sec-fetch-site': 'same-origin', origin: 'https://app.rerun.build' }), segment)
            expect(res.status).toBe(200)
            expect(handler).toHaveBeenCalledTimes(1)
        })

        it('runs the write of the mobile app, which signs it with its token', async () => {
            const handler = vi.fn(async () => ({ inviteUrl: null }))
            const res = await inviteRoute(handler)(new Request('https://app.rerun.build/api/v1/members/invites', { method: 'POST', headers: { authorization: 'Bearer token', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'someone@example.com' }) }), segment)
            expect(res.status).toBe(200)
            expect(handler).toHaveBeenCalledTimes(1)
        })
    })

    it('runs a route for a role that holds its permission', async () => {
        const res = await apiRoute({ auth: { permission: 'workspace.billing' } }, async ({ ctx }) => ({ role: ctx.role }))(post(''), segment)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ role: 'admin' })
    })

    it('answers 401 when the caller has no identity, so the app refreshes its token', async () => {
        mocks.requireWorkspaceContext.mockRejectedValue(new UnauthenticatedError())
        const res = await apiRoute({ auth: 'member' }, async () => ({ ok: true }))(post(''), segment)
        expect(res.status).toBe(401)
        expect(await res.json()).toEqual({ error: 'Unauthorized', code: 'notAuthenticated' })
    })

    // RER-481: the token of a session signed in before two-step was turned on does not carry the flag.
    it('answers 401 twoStepRequired to a session whose account asks for a second step its token predates', async () => {
        mocks.user = { id: 'user-1', app_metadata: { two_step: true }, factors: [] }
        mocks.requireWorkspaceContext.mockRejectedValue(new UnauthenticatedError())
        const res = await apiRoute({ auth: 'member' }, async () => ({ ok: true }))(post(''), segment)
        expect(res.status).toBe(401)
        expect(await res.json()).toMatchObject({ code: 'twoStepRequired' })
    })

    it('answers 401 on a user route without a signed-in user', async () => {
        const res = await apiRoute({ auth: 'user' }, async () => ({ ok: true }))(post(''), segment)
        expect(res.status).toBe(401)
    })

    it('answers 400 with the issues when the body does not match', async () => {
        const route = apiRoute({ auth: 'member', body: z.object({ name: z.string() }) }, async ({ body }) => body)
        const res = await route(post(JSON.stringify({ name: 3 })), segment)
        expect(res.status).toBe(400)
        expect((await res.json()).issues).toHaveLength(1)
    })

    it('answers 400 on malformed JSON', async () => {
        const route = apiRoute({ auth: 'member', body: z.object({}) }, async () => ({}))
        expect((await route(post('{'), segment)).status).toBe(400)
    })

    it('hides a resource outside the workspace behind a 404', async () => {
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new AuthorizationError('coworkerNotFound')
        })
        expect((await route(post(''), segment)).status).toBe(404)
    })

    it('passes an ApiError status through', async () => {
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new ApiError(409, 'Busy')
        })
        const res = await route(post(''), segment)
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ error: 'Busy' })
    })

    it('sends the code an ApiError carries beside its English text', async () => {
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new ApiError(404, { error: 'MCP server not found: acme', code: 'mcpServerNotFound', params: { name: 'acme' } })
        })
        const res = await route(post(''), segment)
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({ error: 'MCP server not found: acme', code: 'mcpServerNotFound', params: { name: 'acme' } })
    })

    it('answers 422 with the English text and the code of a refusal meant for the person', async () => {
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new AppError('serviceKeyRejected', { name: 'Buffer' })
        })
        const res = await route(post(''), segment)
        expect(res.status).toBe(422)
        expect(await res.json()).toEqual({ error: 'Buffer refused this key. Check you copied the right one from Buffer, then try again.', code: 'serviceKeyRejected', params: { name: 'Buffer' } })
    })

    it('answers 500 without leaking the message of an unexpected failure', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new Error('database password is hunter2')
        })
        const res = await route(post(''), segment)
        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({ error: 'Internal error', code: 'generic' })
    })

    it('runs a public route without looking for a caller', async () => {
        const route = apiRoute({ auth: 'public' }, async ({ ctx }) => ({ ctx }))
        const res = await route(post(''), segment)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ctx: null })
        expect(mocks.requireWorkspaceContext).not.toHaveBeenCalled()
    })

    it('names the app build in the log of a failure, to tell an old binary from a hub bug', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new Error('boom')
        })
        const req = new Request('https://app.rerun.build/api/v1/test', { method: 'POST', headers: { 'x-rerun-client': 'ios/1.0.0 (6)' } })
        await route(req, segment)
        expect(log).toHaveBeenLastCalledWith('[api/v1] POST /api/v1/test [ios/1.0.0 (6)] failed', expect.any(Error))
    })

    it('returns the handler result as JSON, and 204 when there is none', async () => {
        const json = await apiRoute({ auth: 'member' }, async () => ({ ok: true }))(post(''), segment)
        expect(await json.json()).toEqual({ ok: true })
        const empty = await apiRoute({ auth: 'member' }, async () => undefined)(post(''), segment)
        expect(empty.status).toBe(204)
    })

    it('counts the build of the app behind a signed-in call, and of nobody on a public one', async () => {
        mocks.recordBuildDay.mockReset()
        const req = new Request('https://app.rerun.build/api/v1/me', { headers: { 'x-rerun-client': 'ios/1.0.2 (38)' } })
        await apiRoute({ auth: 'member' }, async () => ({ ok: true }))(req, segment)
        expect(mocks.recordBuildDay).toHaveBeenCalledWith(req, 'user-1')
        mocks.recordBuildDay.mockReset()
        await apiRoute({ auth: 'public' }, async () => ({ ok: true }))(req, segment)
        expect(mocks.recordBuildDay).not.toHaveBeenCalled()
    })

    it('answers 403 to a member who only uses the Box, not the 422 of a refusal meant for the person', async () => {
        const route = apiRoute({ auth: 'member' }, async () => {
            throw new AccessDeniedError()
        })
        expect((await route(post(''), segment)).status).toBe(403)
    })
})

describe('apiRoute on a mobile endpoint', () => {
    const named = hubEndpoint({ method: 'POST', path: '/api/v1/test/{id}', body: z.object({ name: z.string() }), response: z.object({ name: z.string() }), errors: { 409: z.object({ error: z.string(), reason: z.string() }) } })
    const silent = hubEndpoint({ method: 'POST', path: '/api/v1/test/{id}', response: 'none' })
    const withId = { params: Promise.resolve({ id: 'a-1' }) }
    const send = (body: object) => new Request('https://app.rerun.build/api/v1/test/a-1', { method: 'POST', body: JSON.stringify(body) })

    beforeEach(() => {
        mocks.requireWorkspaceContext.mockReset()
        mocks.requireWorkspaceContext.mockResolvedValue({ userId: 'user-1' })
    })

    it('reads the body with the schema of the registry and hands the path parameters over', async () => {
        const route = apiRoute(named, { auth: 'member' }, async ({ params, body }) => ({ name: `${params.id} ${body.name}` }))
        const res = await route(send({ name: 'Scout' }), withId)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ name: 'a-1 Scout' })
        expect((await route(send({ name: 3 }), withId)).status).toBe(400)
    })

    it('answers a body it cannot read in the words of the route that has them, without running it', async () => {
        const handler = vi.fn(async () => ({ name: '' }))
        const route = apiRoute(named, { auth: 'member', invalidBody: issues => Response.json({ error: 'Name it', reason: String(issues[0].path[0]) }, { status: 409 }) }, handler)
        const res = await route(send({ name: 3 }), withId)
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ error: 'Name it', reason: 'name' })
        expect(handler).not.toHaveBeenCalled()
    })

    it('answers 500 rather than a body the app could not read, and says why in the log', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const route = apiRoute(named, { auth: 'member' }, async () => ({ name: 3 }) as unknown as { name: string })
        const res = await route(send({ name: 'Scout' }), withId)
        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({ error: 'Response breaks the mobile contract' })
        expect(log).toHaveBeenCalledWith(expect.stringContaining('breaks the mobile contract: the body'), expect.anything())
    })

    it('answers 500 for a success under another status than the registry says', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const route = apiRoute(silent, { auth: 'member' }, async () => ({ ok: true }))
        expect((await route(send({}), withId)).status).toBe(500)
        expect((await apiRoute(silent, { auth: 'member' }, async () => undefined)(send({}), withId)).status).toBe(204)
    })

    it('checks a refusal the route built against the body the app reads for its status', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const readable = apiRoute(named, { auth: 'member' }, async () => Response.json({ error: 'Taken', reason: 'taken' }, { status: 409 }))
        expect((await readable(send({ name: 'Scout' }), withId)).status).toBe(409)
        const unreadable = apiRoute(named, { auth: 'member' }, async () => Response.json({ error: 'Taken' }, { status: 409 }))
        expect((await unreadable(send({ name: 'Scout' }), withId)).status).toBe(500)
        const other = apiRoute(named, { auth: 'member' }, async () => Response.json({ message: 'no error field' }, { status: 418 }))
        expect((await other(send({ name: 'Scout' }), withId)).status).toBe(500)
    })

    it('names the endpoint it answers for, for the coverage test', () => {
        expect(apiRoute(named, { auth: 'member' }, async () => ({ name: '' })).endpoint).toBe(named)
        expect(hubErrorSchema.safeParse({ error: 'x', extra: 1 }).success).toBe(true)
    })
})

describe('apiRoute body size', () => {
    const MB = 1024 * 1024
    const url = 'https://app.rerun.build/api/v1/test'

    beforeEach(() => {
        mocks.requireWorkspaceContext.mockReset()
        mocks.requireWorkspaceContext.mockResolvedValue({ userId: 'user-1' })
    })

    it('answers 413 to a public route sent a body that never ends, and stops reading it', async () => {
        const body = endlessBody()
        const handler = vi.fn(async () => ({}))
        const res = await apiRoute({ auth: 'public', body: z.object({ email: z.string() }) }, handler)(streamedRequest(url, body.stream), segment)
        expect(res.status).toBe(413)
        expect(handler).not.toHaveBeenCalled()
        expect(body.pulled()).toBeLessThan(MB)
    })

    it('answers 413 to a body whose announced length is past the cap, before reading it', async () => {
        const body = endlessBody()
        const res = await apiRoute({ auth: 'member', body: z.object({}) }, async () => ({}))(streamedRequest(url, body.stream, { 'content-length': String(50 * MB) }), segment)
        expect(res.status).toBe(413)
        expect(body.pulled()).toBeLessThan(MB)
    })

    it('stops a signed-in route at its own cap', async () => {
        const body = endlessBody()
        const res = await apiRoute({ auth: 'member', body: z.object({}) }, async () => ({}))(streamedRequest(url, body.stream), segment)
        expect(res.status).toBe(413)
        expect(body.pulled()).toBeLessThan(11 * MB)
    })

    it('still reads the largest body a route takes: a sticker picture of 8 MB', async () => {
        const data = 'a'.repeat(8_000_000)
        const route = apiRoute({ auth: 'member', body: z.object({ data: z.string() }) }, async ({ body }) => ({ length: body.data.length }))
        const res = await route(new Request(url, { method: 'POST', body: JSON.stringify({ data }) }), segment)
        expect(await res.json()).toEqual({ length: 8_000_000 })
    })

    it('still reads a sign-in request on a public route', async () => {
        const route = apiRoute({ auth: 'public', body: z.object({ email: z.string() }) }, async ({ body }) => body)
        const res = await route(new Request(url, { method: 'POST', body: JSON.stringify({ email: 'ana@example.com' }) }), segment)
        expect(await res.json()).toEqual({ email: 'ana@example.com' })
    })
})
