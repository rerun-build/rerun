import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { readCheckinPoints } from '@/lib/foreman/checkin-thread'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getCheckinPoints, { auth: 'member' }, async ({ ctx, params }) => ({ points: await readCheckinPoints(ctx, params.id) }))
