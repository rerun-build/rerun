import { receiveHealthDays } from '@/app/api/_services/health-data.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.sendHealthDays, { auth: 'member' }, async ({ ctx, body }) => receiveHealthDays(ctx, body))
