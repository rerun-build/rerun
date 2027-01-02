import { saveAddon } from '@/app/api/_services/addon-changes.service'
import { mailLevelsSave } from '@/app/api/v1/_lib/addons'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setAddonMailLevels, { auth: 'member' }, async ({ body }) => {
    await saveAddon(mailLevelsSave(body))
})
