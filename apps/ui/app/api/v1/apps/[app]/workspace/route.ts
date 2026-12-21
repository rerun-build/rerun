import { AppActionError } from '@/app/api/_services/apps.service'
import { connectSlackWorkspace } from '@/app/api/_services/slack-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isSlack, paidAppOf, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { refreshTokenIn } from '@/lib/apps/slack/token-input'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The customer's Slack, set up once with the configuration token an admin pastes from api.slack.com/apps.
export const POST = apiRoute(mobileApi.connectSlackWorkspace, { auth: { permission: 'apps.paid' } }, async ({ params, body }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isSlack)
        const refreshToken = refreshTokenIn(body.pasted)
        if (!refreshToken) throw new AppActionError('refused', 'slackTokenRefused')
        return connectSlackWorkspace(refreshToken)
    })
)
