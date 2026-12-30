import { saveAddon } from '@/app/api/_services/addon-changes.service'
import { memberSave } from '@/app/api/v1/_lib/addons'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setAddonCoworker, { auth: 'member' }, async ({ params, body }) => {
    await saveAddon(memberSave(params, body))
})
