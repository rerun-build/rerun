import { listSystemMessages } from '@/app/api/_services/system-message.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listSystemMessages, { auth: 'member' }, async ({ ctx }) => listSystemMessages(ctx))
