import { AppActionError } from '@/app/api/_services/apps.service'
import { addCoworkerToTeams } from '@/app/api/_services/teams-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isTeams, paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { FOREMAN_AGENT_ID, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The coworker joins the organization's Teams, under its own name. It leaves by its account, like any other.
export const POST = apiRoute(mobileApi.addCoworkerToTeams, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isTeams)
        // The Chief of Staff, named by its address, is talked to in the app, never in Teams.
        if (params.id === FOREMAN_AGENT_ID) throw new AppActionError('refused', 'teamsCoworkersOnly')
        return addCoworkerToTeams(rowId(params.id))
    })
)
