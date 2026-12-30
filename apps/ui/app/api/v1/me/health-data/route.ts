import { readHealthDataView, shareHealthData, stopSharingHealthData } from '@/app/api/_services/health-data.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getHealthData, { auth: 'member' }, async ({ ctx }) => readHealthDataView(ctx))

export const PUT = apiRoute(mobileApi.shareHealthData, { auth: 'member' }, async ({ ctx, body }) => shareHealthData(ctx, body))

export const DELETE = apiRoute(mobileApi.stopSharingHealthData, { auth: 'member' }, async ({ ctx }) => stopSharingHealthData(ctx))
