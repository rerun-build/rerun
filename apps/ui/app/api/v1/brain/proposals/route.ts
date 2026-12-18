import { listBrainProposalsAction } from '@/app/api/_actions/brain.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The changes coworkers propose to the Brain, still waiting for a decision.
export const GET = apiRoute(mobileApi.listBrainProposals, { auth: 'member' }, async () => ({ proposals: await listBrainProposalsAction() }))
