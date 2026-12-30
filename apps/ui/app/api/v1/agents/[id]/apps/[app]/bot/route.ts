import { AppActionError } from '@/app/api/_services/apps.service'
import { addCoworkerToTelegram } from '@/app/api/_services/telegram-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isTelegram, paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { FOREMAN_AGENT_ID, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The bot made in @BotFather becomes the coworker's: the token is checked with Telegram, the bot's
// messages pointed at the hub. A coworker whose token was revoked takes a new one the same way.
export const POST = apiRoute(mobileApi.addTelegramBot, { auth: { permission: 'apps.paid' } }, async ({ params, body }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isTelegram)
        // The Chief of Staff, named by its address, is talked to in the app, never in Telegram.
        if (params.id === FOREMAN_AGENT_ID) throw new AppActionError('refused', 'telegramCoworkersOnly')
        // A shipped build reads when the trial ends: Telegram has none.
        return { ...(await addCoworkerToTelegram(rowId(params.id), body.token)), trialEndsAt: null }
    })
)
