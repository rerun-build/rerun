'use server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { patchNotificationPrefs, patchNotificationPrefsEverywhere } from '@/app/api/_services/notification-prefs.service'
import { verifyUnsubscribeToken } from '@rerun/cloud/email'
import { notificationPrefsPatchSchema, prefsInWorkspace, type NotificationPrefsPatch } from '@/lib/notifications/prefs'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { getServerSession } from '@/supabase/session/getServerSession'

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

// `loud`: the coworkers set to « All activity », which reach the person whatever the scope says.
export type IslandAlertPrefs = { opens: boolean; sound: boolean; loud: string[] }

// What the desktop app's notch island may do on its own as a coworker's note comes in, by the caller's
// notification settings in the workspace it shows: « Nothing » keeps it shut and silent, as it keeps
// the toasts, except for a coworker set to « All activity », and the sound follows the Sound channel.
// Read by the island's window, which has no session store of its own.
export async function islandAlertPrefsAction(): Promise<IslandAlertPrefs> {
    const { user, membership } = await getServerSession()
    if (!user || !membership) return { opens: false, sound: false, loud: [] }
    const prefs = prefsInWorkspace(user.email_notification_prefs, membership.notification_prefs)
    const opens = prefs.scope !== 'nothing'
    const loud = Object.entries(prefs.coworkers).flatMap(([agentId, rule]) => (rule.mode === 'everything' ? [agentId] : []))
    return { opens, sound: (opens || loud.length > 0) && prefs.sound, loud }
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
