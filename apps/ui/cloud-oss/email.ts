import 'server-only'

import { pushNotification as pushToBrowsers } from '@/app/api/_services/push.service'
import { webPushKeys } from '@/lib/notifications/web-push-config'

export { sendNotificationEmail, sendPublishedAccessCodeEmail, sendSignInCodeEmail, sendWorkspaceInviteEmail } from '@/app/api/_services/email.service'
export { BANNER_WARM_BACKGROUND_MS, BANNER_WARM_INLINE_MS, alertBanner, emailBoardBanner, emailPortrait } from '@/lib/email/board-banner'
export { buildUnsubscribeUrl, verifyUnsubscribeToken } from '@/lib/email/unsubscribeToken'

// A self-hosted install sends its emails through its own Resend account (RESEND_API_KEY, RESEND_FROM).
// Without one nothing is sent: an invitation hands its link to the person who sent it, and a
// published page cannot invite by code.
export const EMAIL_DELIVERY = Boolean(process.env.RESEND_API_KEY)

// The mobile app talks to Rerun Cloud only, so a self-hosted hub has no phone to push to: it pushes to
// the browsers subscribed to it, once it has its VAPID pair (WEB_PUSH_VAPID_*), and does nothing without.
export async function pushNotification(...args: Parameters<typeof pushToBrowsers>): Promise<void> {
    if (webPushKeys()) await pushToBrowsers(...args)
}
