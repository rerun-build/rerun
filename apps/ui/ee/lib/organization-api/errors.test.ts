import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { AppError } from '@/lib/i18n/action-error'
import { apiFailureOf, OrganizationApiFailure } from './errors'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionWorkspace: vi.fn(), getSessionIdentity: vi.fn() }))

afterEach(() => vi.restoreAllMocks())

describe('apiFailureOf', () => {
    it('answers a refusal of the API as it was thrown, with its reason', () => {
        expect(apiFailureOf(new OrganizationApiFailure(403, 'read_only_key', 'Read only.'), 'x')).toEqual({ status: 403, body: { error: { code: 'read_only_key', message: 'Read only.' } } })
        expect(apiFailureOf(new OrganizationApiFailure(409, 'conflict', 'Taken.', 'externalIdTaken'), 'x').body.error.reason).toBe('externalIdTaken')
    })

    it('answers a request that does not match its schema with a 400 and its issues', () => {
        const parsed = z.object({ name: z.string() }).safeParse({})
        const { status, body } = apiFailureOf(parsed.error, 'x')
        expect(status).toBe(400)
        expect(body.error.code).toBe('invalid_request')
        expect(body.error.issues).toEqual(parsed.error!.issues)
    })

    it('tells an agent setting the brand and the domains what to correct', () => {
        expect(apiFailureOf(new AppError('brandIconNotSquare'), 'x')).toMatchObject({ status: 400, body: { error: { code: 'invalid_request', reason: 'brandIconNotSquare' } } })
        expect(apiFailureOf(new AppError('domainTaken'), 'x')).toMatchObject({ status: 409, body: { error: { code: 'conflict', reason: 'domainTaken' } } })
        expect(apiFailureOf(new AppError('domainNotFound'), 'x')).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } })
        expect(apiFailureOf(new AppError('domainsUnavailable'), 'x')).toMatchObject({ status: 422, body: { error: { code: 'refused', reason: 'domainsUnavailable' } } })
    })

    it('answers a missing identity with a 401, before any other refusal of the hub', () => {
        expect(apiFailureOf(new UnauthenticatedError(), 'x')).toMatchObject({ status: 401, body: { error: { code: 'unauthorized' } } })
    })

    it.each([
        ['organizationWorkspaceLimit', 409, 'workspace_limit_reached'],
        ['organizationSuspended', 403, 'organization_suspended'],
        ['organizationOwnerOnly', 403, 'forbidden'],
        ['externalIdTaken', 409, 'conflict'],
        ['userNotMember', 404, 'not_found'],
        ['invitationNotFound', 404, 'not_found'],
        ['webhookNotFound', 404, 'not_found'],
        ['regionUnknown', 400, 'invalid_request'],
    ] as const)('names what an integration has to do for %s', (code, status, apiCode) => {
        expect(apiFailureOf(new AppError(code, code === 'organizationWorkspaceLimit' ? { max: 3 } : undefined), 'x')).toMatchObject({ status, body: { error: { code: apiCode, reason: code } } })
    })

    it('answers a denied Box with a 403, and what is outside the organization as missing', () => {
        expect(apiFailureOf(new AccessDeniedError(), 'x')).toMatchObject({ status: 403, body: { error: { code: 'forbidden' } } })
        expect(apiFailureOf(new AuthorizationError('workspaceNotFound'), 'x')).toMatchObject({ status: 404, body: { error: { code: 'not_found', reason: 'workspaceNotFound' } } })
    })

    it('answers any other refusal of the hub with a 422 and its code', () => {
        expect(apiFailureOf(new AppError('nameRequired'), 'x')).toMatchObject({ status: 422, body: { error: { code: 'refused', reason: 'nameRequired' } } })
        expect(apiFailureOf(new AppError('regionUnavailable'), 'x')).toMatchObject({ status: 422, body: { error: { code: 'refused', reason: 'regionUnavailable' } } })
    })

    it('keeps what is unexpected in the logs and says nothing of it', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const { status, body } = apiFailureOf(new Error('relation "secret_table" does not exist'), 'GET /x')
        expect(status).toBe(500)
        expect(body.error.code).toBe('internal')
        expect(JSON.stringify(body)).not.toContain('secret_table')
        expect(log).toHaveBeenCalled()
    })
})
