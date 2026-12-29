import { runHeldSessionMessage } from '@/app/api/_services/chat.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.runHeldMessage, { auth: 'member' }, async ({ params }) => ({ runId: await runHeldSessionMessage(params.id) }))
