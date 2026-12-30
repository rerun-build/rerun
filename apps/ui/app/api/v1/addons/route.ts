import { readAddons, readMachineAddons } from '@/app/api/_services/addons.service'
import { addonSummary } from '@/app/api/v1/_lib/addons'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getAddons, { auth: 'member' }, async ({ query }) => {
    const views = await (query.part === 'machine' ? readMachineAddons() : readAddons())
    return { addons: views.map(addonSummary) }
})
