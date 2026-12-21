import { addCoworkerToSlack } from '@/app/api/_services/slack-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppActionError } from '@/app/api/_services/apps.service'
import { isSlack, paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { FOREMAN_AGENT_ID, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The coworker's own app in the customer's Slack, and the Slack page that allows it in: the app opens it
// in the browser and reads the accounts again until the coworker shows up connected.
export const POST = apiRoute(mobileApi.addCoworkerToSlack, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isSlack)
        // The Chief of Staff, named by its address, is talked to in the app, never in Slack.
        if (params.id === FOREMAN_AGENT_ID) throw new AppActionError('refused', 'slackCoworkersOnly')
        return addCoworkerToSlack(rowId(params.id))
    })
)
