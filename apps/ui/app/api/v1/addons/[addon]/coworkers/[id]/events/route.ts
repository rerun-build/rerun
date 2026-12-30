import { saveAddon } from '@/app/api/_services/addon-changes.service'
import { eventsSave } from '@/app/api/v1/_lib/addons'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setAddonEvents, { auth: 'member' }, async ({ params, body }) => {
    await saveAddon(eventsSave(params, body))
})
