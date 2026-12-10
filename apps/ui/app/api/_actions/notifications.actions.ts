'use server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { patchNotificationPrefs, patchNotificationPrefsEverywhere } from '@/app/api/_services/notification-prefs.service'
import { verifyUnsubscribeToken } from '@rerun/cloud/email'
import { notificationPrefsPatchSchema, type NotificationPrefsPatch } from '@/lib/notifications/prefs'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

export type UpdatePrefsResult = { ok: true } | ActionFailure

// Persist a partial set of the caller's notification preferences in the open workspace (settings page
// or notifications dialog). The user and the workspace come from the auth session (never the client);
// the rows update live in the UI via the realtime subscriptions of SessionProvider.
export async function updateNotificationPrefsAction(patch: NotificationPrefsPatch): Promise<UpdatePrefsResult> {
    try {
        const parsed = notificationPrefsPatchSchema.safeParse(patch)
        if (!parsed.success) return failure('invalidPreferences')

        const ctx = await requireWorkspaceContext()
        await patchNotificationPrefs(ctx.userId, ctx.workspace.id, parsed.data)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'updatePreferencesFailed')
    }
}

// Persist a partial set of preferences from an email unsubscribe link. Authenticated by the signed
// token (never the session), so it works for a logged-out recipient clicking from their inbox.
export async function updateNotificationPrefsByTokenAction(token: string, patch: NotificationPrefsPatch): Promise<UpdatePrefsResult> {
    try {
        const parsed = notificationPrefsPatchSchema.safeParse(patch)
        if (!parsed.success) return failure('invalidPreferences')

        const target = verifyUnsubscribeToken(token)
        if (!target) return failure('linkInvalidOrExpired')

        await patchNotificationPrefsEverywhere(target.userId, parsed.data)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'updatePreferencesFailed')
    }
}
