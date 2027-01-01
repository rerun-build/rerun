import { disconnectTeams, getTeamsSetup } from '@/app/api/_services/teams-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isTeams, paidAppOf, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The customer's Microsoft 365: where its admin signs in once, and whether that still holds. The app opens
// the sign-in in the browser and reads this again until it does.
export const GET = apiRoute(mobileApi.getTeamsSetup, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isTeams)
        return getTeamsSetup()
    })
)

export const DELETE = apiRoute(mobileApi.disconnectTeams, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isTeams)
        await disconnectTeams()
    })
)
