import { decideRoutineOfferAction, readRoutineOfferAction } from '@/app/api/_actions/routine-offer.actions'
import { ApiError, apiRoute, deniedStatus } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The offer to make the first real mission of a trial a routine, if this conversation has one waiting.
export const GET = apiRoute(mobileApi.getRoutineOffer, { auth: 'member' }, async ({ params }) => ({ offer: await readRoutineOfferAction(params.id) }))

// "Yes, every morning" makes the routine at once; "Not now" puts the offer away. 409 once answered.
export const POST = apiRoute(mobileApi.decideRoutineOffer, { auth: 'member' }, async ({ params, body }) => {
    const decided = await decideRoutineOfferAction(params.id, body.decision, body.timezone)
    if (!decided.success) throw new ApiError(decided.answered ? 409 : deniedStatus(decided.denied, 503), decided.error ? { ...decided, error: decided.error } : refusal('createScheduleFailed'))
    return { slug: decided.slug }
})
