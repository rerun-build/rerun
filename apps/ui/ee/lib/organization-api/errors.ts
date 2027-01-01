import type { OrganizationApiError, OrganizationApiErrorCode } from '@rerun/contracts'
import { z } from 'zod'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { EngineRequestError } from '@/lib/engine/client/errors'
import { AppError, type ErrorCode } from '@/lib/i18n/action-error'

// A refusal of the organization API, with the status of its REST answer.
export class OrganizationApiFailure extends Error {
    constructor(
        readonly status: number,
        readonly code: OrganizationApiErrorCode,
        message: string,
        readonly reason?: string,
    ) {
        super(message)
        this.name = 'OrganizationApiFailure'
    }
}

// What a workspace's machine turned down, the caller's to fix. A 401 is the hub's own key to the machine:
// an outage of Rerun's, so it is not one.
export function isMachineRefusal(err: unknown): err is EngineRequestError {
    return err instanceof EngineRequestError && err.status >= 400 && err.status < 500 && err.status !== 401
}

// The refusals that name what an integration has to do differently, before the generic ones.
const REASON_FAILURES: Partial<Record<ErrorCode, { status: number; code: OrganizationApiErrorCode }>> = {
    organizationPlanNotStarted: { status: 409, code: 'plan_not_started' },
    organizationWorkspaceLimit: { status: 409, code: 'workspace_limit_reached' },
    organizationSuspended: { status: 403, code: 'organization_suspended' },
    organizationOwnerOnly: { status: 403, code: 'forbidden' },
    organizationSeatsBusy: { status: 409, code: 'conflict' },
    externalIdTaken: { status: 409, code: 'conflict' },
    userNotMember: { status: 404, code: 'not_found' },
    roleNotFound: { status: 404, code: 'not_found' },
    accessProfileNotFound: { status: 404, code: 'not_found' },
    accessProfileNameTaken: { status: 409, code: 'conflict' },
    accessProfileInUse: { status: 409, code: 'conflict' },
    templateAlreadyAdded: { status: 409, code: 'conflict' },
    accessProfileDefault: { status: 409, code: 'conflict' },
    aiProfileNotFound: { status: 404, code: 'not_found' },
    aiProfileNameTaken: { status: 409, code: 'conflict' },
    aiProfileInUse: { status: 409, code: 'conflict' },
    aiProfileDefault: { status: 409, code: 'conflict' },
    organizationModelKeyNotFound: { status: 404, code: 'not_found' },
    organizationModelKeyNameTaken: { status: 409, code: 'conflict' },
    organizationModelKeyInUse: { status: 409, code: 'conflict' },
    invitationNotFound: { status: 404, code: 'not_found' },
    webhookNotFound: { status: 404, code: 'not_found' },
    coworkerImageNotFound: { status: 404, code: 'not_found' },
    coworkerImageLimit: { status: 409, code: 'conflict' },
    regionUnknown: { status: 400, code: 'invalid_request' },
    brandIconNotSquare: { status: 400, code: 'invalid_request' },
    brandIconTooSmall: { status: 400, code: 'invalid_request' },
    imageUnreadable: { status: 400, code: 'invalid_request' },
    imageTooLarge: { status: 400, code: 'invalid_request' },
    chooseImage: { status: 400, code: 'invalid_request' },
    noLogoFound: { status: 400, code: 'invalid_request' },
    domainNotFound: { status: 404, code: 'not_found' },
    domainInvalid: { status: 400, code: 'invalid_request' },
    domainReserved: { status: 400, code: 'invalid_request' },
    domainTaken: { status: 409, code: 'conflict' },
    domainAlreadyAdded: { status: 409, code: 'conflict' },
    domainLimit: { status: 409, code: 'conflict' },
    emailDomainAlreadySet: { status: 409, code: 'conflict' },
    pagesDomainSharesApp: { status: 409, code: 'conflict' },
}

export type ApiFailureAnswer = { status: number; body: OrganizationApiError }

function answer(status: number, code: OrganizationApiErrorCode, message: string, extra: { reason?: string; issues?: unknown[] } = {}): ApiFailureAnswer {
    return { status, body: { error: { code, message, ...extra } } }
}

// What a caller reads of any failure: a refusal says why in English with the hub's own code, anything
// unexpected stays in the logs.
export function apiFailureOf(err: unknown, where: string): ApiFailureAnswer {
    if (err instanceof OrganizationApiFailure) return answer(err.status, err.code, err.message, err.reason ? { reason: err.reason } : {})
    if (err instanceof z.ZodError) return answer(400, 'invalid_request', 'The request does not match what this operation reads.', { issues: err.issues })
    if (err instanceof UnauthenticatedError) return answer(401, 'unauthorized', 'Missing or invalid API key.')
    if (err instanceof AppError) {
        const mapped = REASON_FAILURES[err.code]
        if (mapped) return answer(mapped.status, mapped.code, err.message, { reason: err.code })
        if (err instanceof AccessDeniedError) return answer(403, 'forbidden', err.message, { reason: err.code })
        // Past authentication, what is outside the organization reads as missing.
        if (err instanceof AuthorizationError) return answer(404, 'not_found', err.message, { reason: err.code })
        return answer(422, 'refused', err.message, { reason: err.code })
    }
    console.error(`[organization-api] ${where} failed`, err)
    return answer(500, 'internal', 'Something went wrong on our side. Try again in a moment.')
}
