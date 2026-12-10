'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'

import { updateNotificationPrefsAction } from '@/app/api/_actions/notifications.actions'
import { coworkerRuleOf, mergeNotificationPrefs, prefsInWorkspace, type CoworkerRule, type NotificationPrefs, type NotificationPrefsPatch } from '@/lib/notifications/prefs'
import { useSession } from '@/supabase/session/SessionProvider'

// What was just changed, shown before the users row comes back over realtime. Shared, so the bell,
// the dialog and the inbox menu never disagree for the second the write takes. `basis` is the stored
// value it was built on: the pending value goes once that changes, not when another surface mounts.
// `inFlight` counts the writes still running: the row of the first of two quick changes must not
// clear what the second one is still saving.
const usePendingPrefs = create<{ pending: NotificationPrefs | null; basis: unknown; inFlight: number }>(() => ({ pending: null, basis: undefined, inFlight: 0 }))

let saving: Promise<void> = Promise.resolve()

// One object per pair of stored rows, whichever surface asks: `basis` is compared by identity.
let lastStored: { account: unknown; member: unknown; prefs: NotificationPrefs } | null = null

export function storedNotificationPrefs(account: unknown, member: unknown): NotificationPrefs {
    if (!lastStored || lastStored.account !== account || lastStored.member !== member) lastStored = { account, member, prefs: prefsInWorkspace(account, member) }
    return lastStored.prefs
}

export function useNotificationPrefs() {
    const { user, memberNotificationPrefs } = useSession()
    const stored = storedNotificationPrefs(user?.email_notification_prefs, memberNotificationPrefs)
    const pending = usePendingPrefs(s => s.pending)
    const t = useTranslations('notifications.settings')
    const errorText = useErrorText()

    useEffect(() => {
        const { basis, inFlight } = usePendingPrefs.getState()
        if (basis === stored) return
        usePendingPrefs.setState(inFlight === 0 ? { pending: null, basis: stored } : { basis: stored })
    }, [stored])

    const prefs = pending ?? stored

    const update = useCallback(
        (patch: NotificationPrefsPatch) => {
            const current = usePendingPrefs.getState().pending ?? stored
            usePendingPrefs.setState(s => ({ pending: mergeNotificationPrefs(current, patch), basis: stored, inFlight: s.inFlight + 1 }))
            saving = saving
                .then(async () => {
                    const result = await updateNotificationPrefsAction(patch).catch(() => ({ ok: false as const, error: t('networkError') }))
                    if (result.ok) return
                    usePendingPrefs.setState({ pending: null })
                    toast.error(t('saveFailed'), { description: errorText(result) })
                })
                .finally(() => usePendingPrefs.setState(s => ({ inFlight: s.inFlight - 1 })))
        },
        [stored, t, errorText]
    )

    const setCoworkerRule = useCallback((agentId: string, rule: CoworkerRule) => update({ coworkers: { [agentId]: rule } }), [update])

    const ruleOf = useCallback((agentId: string | null | undefined) => coworkerRuleOf(prefs, agentId), [prefs])

    return { prefs, update, setCoworkerRule, ruleOf }
}
