import { readMachineSaturationView } from '@/app/api/_services/machine-saturation.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getMachineSaturation, { auth: 'member' }, async ({ ctx }) => readMachineSaturationView(ctx))
