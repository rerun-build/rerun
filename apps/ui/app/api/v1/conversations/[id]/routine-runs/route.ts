import { listConversationRoutineRuns } from '@/app/api/_services/conversation-routine-runs.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listConversationRoutineRuns, { auth: 'member' }, async ({ params }) => listConversationRoutineRuns(params.id))
