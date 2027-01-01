import { readAddons, readMachineAddons } from '@/app/api/_services/addons.service'
import { addonSummary } from '@/app/api/v1/_lib/addons'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { clientReadsAddon } from '@/app/api/v1/_lib/legacy-client'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getAddons, { auth: 'member' }, async ({ req, query }) => {
    const views = await (query.part === 'machine' ? readMachineAddons() : readAddons())
    return { addons: views.filter(view => clientReadsAddon(req, view.slug)).map(addonSummary) }
})
