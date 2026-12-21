import { disconnectConnection } from '@/app/api/_services/apps.service'
import { removeCoworkerFromSlack } from '@/app/api/_services/slack-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The account leaves the workspace and its coworkers; its slot stays on the bill. A coworker leaves
// Slack the way Slack Pro takes it out.
export const DELETE = apiRoute(mobileApi.disconnectPaidAppAccount, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        const slug = await paidAppOf(params)
        if (slug === 'slack') await removeCoworkerFromSlack(rowId(params.id))
        else await disconnectConnection(slug, rowId(params.id))
    })
)
