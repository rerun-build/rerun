import { decideBrainProposalAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.decideBrainProposal, { auth: 'member' }, async ({ params, body }) => {
    const { decision, ...edits } = body
    const decided = await decideBrainProposalAction(params.id, decision, edits)
    if (!decided.ok) throw new ApiError(503, decided)
    return { proposal: decided.proposal }
})
