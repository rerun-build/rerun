'use client'

import { firstNameOf, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, SYSTEM_SENDER_NAME } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'
import type { NotificationKind } from '@/lib/engine/types'
import { errorHeadline } from '@/lib/notifications/attention-details'
import { noticeText } from '@/lib/notifications/notice-copy'
import { ANNOUNCED_STATUS, FINISHED_STATUS, SYSTEM_STATUS } from '@/lib/notifications/announcement'
import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { appIconUrl } from '@/lib/brand/icons'
import { notificationUrl } from '@/lib/app-url'
import { answerPushesOf, playNotificationSoundOnce, showBrowserNotification } from '@/lib/notifications/browser'
import { syncWebPush } from '@/lib/notifications/web-push'
import { MEMBER_MENTIONED_EVENT } from '@/lib/notifications/mention'
import { openConversationFromNotification } from '@/lib/notifications/open-conversation'
import { openMention } from '@/lib/notifications/open-inbox-item'
import { lostVaultEntryOf } from '@/lib/vault/alert'
import { openRunAlert } from '@/lib/notifications/open-run-alert'
import { runAlertOf } from '@/lib/notifications/run-alerts'
import { SYSTEM_MESSAGE_EVENT } from '@/lib/notifications/system-message'
import { scriptRoutineSlugOf } from '@/lib/notifications/inbound'
import { isScheduledSource } from '@/lib/notifications/prefs'
import { deliveryFor, recipientReason } from '@/lib/notifications/routing'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useMentionsStore } from '@/stores/mentions.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'
import { useChatErrorCopy } from '@/hooks/useChatErrorCopy'
import { storedNotificationPrefs } from '@/hooks/useNotificationPrefs'

// Turns incoming `notifications` rows into a hub announcement, an optional sound, and (when the tab
// is hidden) an OS notification. The hub already decided who a row reaches and why; this only picks
// how loud, from the user's channels.
export function useNotificationsRealtime(workspaceId: number | undefined) {
    const { user, memberNotificationPrefs } = useSession()
    const iconUrl = appIconUrl(useBrand())
    const iconUrlRef = useRef(iconUrl)
    useEffect(() => {
        iconUrlRef.current = iconUrl
    }, [iconUrl])
    // Again for each account signed in: this browser's subscription follows whoever uses it now.
    useEffect(() => {
        if (user?.id) void syncWebPush()
    }, [user?.id])
    useEffect(() => answerPushesOf(workspaceId), [workspaceId])
    const prefs = storedNotificationPrefs(user?.email_notification_prefs, memberNotificationPrefs)
    const prefsRef = useRef(prefs)
    useEffect(() => {
        prefsRef.current = prefs
    }, [prefs])
    const userIdRef = useRef(user?.id)
    useEffect(() => {
        userIdRef.current = user?.id
    }, [user?.id])
    const vault = useWorkspaceFeature('vault')
    const vaultRef = useRef(vault)
    useEffect(() => {
        vaultRef.current = vault
    }, [vault])
    const tErrors = useChatErrorCopy()
    const tErrorsRef = useRef(tErrors)
    useEffect(() => {
        tErrorsRef.current = tErrors
    }, [tErrors])
    const t = useTranslations('notifications.toast')
    const tNotices = useTranslations('notifications.notices')
    const tMention = useTranslations('notifications.inbox.mention')
    const tAlerts = useTranslations('notifications.settings.alerts')
    const copyRef = useRef({ t, tNotices, tMention, tAlerts })
    useEffect(() => {
        copyRef.current = { t, tNotices, tMention, tAlerts }
    }, [t, tNotices, tMention, tAlerts])

    useRealtimeSubscription('notifications', {
        channelId: `notifications-ws-${workspaceId}`,
        filter: workspaceId ? { column: 'workspace_id', value: workspaceId } : undefined,
        enabled: !!workspaceId,
        onInsert: row => {
            if (row.event === MEMBER_MENTIONED_EVENT) {
                // A teammate's `@`: it waits in the inbox of the one it names, and rings like a question.
                const mention = useMentionsStore.getState().arrive(row)
                if (!mention) return
                const delivery = deliveryFor(prefsRef.current, 'mentioned', 'info', mention.agentId)
                if (delivery === 'none') return
                const title = copyRef.current.tMention('title', { name: firstNameOf(mention.authorName) })
                const message = copyRef.current.tMention('body', { agent: mention.agentName, message: mention.message })
                if (prefsRef.current.toast) {
                    useNotificationsStore.getState().announce({ id: row.id, agentId: mention.agentId, status: 'mentioned', headline: message, message, engineSessionId: mention.engineSessionId, engineRunId: null, createdAt: row.created_at, mention })
                }
                if (delivery === 'sound') playNotificationSoundOnce(row.id)
                showBrowserNotification({ title, body: message, tag: row.id, icon: iconUrlRef.current, onClick: () => openMention(mention), url: notificationUrl(row.id, window.location.origin) })
                return
            }
            if (row.event === SYSTEM_MESSAGE_EVENT) {
                // A message of the team behind the app: it waits in the inbox of the one it names, and never rings.
                const system = useSystemMessagesStore.getState().arrive(row)
                if (!system || !prefsRef.current.toast) return
                useNotificationsStore.getState().announce({ id: row.id, agentId: null, status: SYSTEM_STATUS, headline: system.title, message: system.message, engineSessionId: null, engineRunId: null, createdAt: row.created_at, system })
                showBrowserNotification({ title: SYSTEM_SENDER_NAME, body: system.title, tag: row.id, icon: iconUrlRef.current, onClick: () => useSystemMessagesStore.getState().open(system), url: notificationUrl(row.id, window.location.origin) })
                return
            }
            const kind = row.kind as NotificationKind
            const reason = recipientReason(row.recipients, userIdRef.current)
            if (!reason) return
            if (kind === 'done' && reason !== 'legacy') void useUnseenRunsStore.getState().refresh()
            const fromForeman = row.engine_agent_id === FOREMAN_AGENT_ID
            // The Chief of Staff answers and asks in its own column: in the browser, only its heads-ups
            // reach further, under no coworker of the board.
            if (fromForeman && kind !== 'info') return
            // A row stored by a hub that predates recipients names nobody: a quiet toast, never a sound.
            const delivery = reason === 'legacy' ? 'toast' : deliveryFor(prefsRef.current, reason, kind, fromForeman ? FOREMAN_AGENT_ID : row.agent_id)
            if (delivery === 'none') return
            // A run finishing in the conversation panel the user is looking at is already on screen.
            // The panel is known per coworker, not per conversation: a run of the same coworker in
            // another tab goes quiet too, which is rare enough.
            if (kind === 'done' && isWatching(row.agent_id)) return

            const agent = row.agent_id && !fromForeman ? useBoardStore.getState().agents.find(a => a.id === row.agent_id) : undefined
            // A connection of the Vault that stopped working is about the app, not a coworker.
            const lostEntry = lostVaultEntryOf(row)
            // An alert the member set is named after its coworker, or its kind when it counts several.
            const firing = runAlertOf(row)
            const runAlert = firing ? { ...firing, name: agent?.name ?? copyRef.current.tAlerts(`kinds.${firing.alertKind}.label`) } : null
            const agentName = runAlert ? runAlert.name : lostEntry ? lostEntry.app : fromForeman ? (useForemanStore.getState().name ?? FOREMAN_DISPLAY_NAME) : (agent?.name ?? copyRef.current.t('coworker'))
            const scheduled = isScheduledSource(row.source)
            const title = scheduled ? copyRef.current.t('scheduledTask', { name: agentName }) : agentName
            const message = noticeText(row, copyRef.current.tNotices)

            const status = kind === 'done' ? FINISHED_STATUS : ANNOUNCED_STATUS[kind]
            const shown = prefsRef.current.toast && !!status
            const scriptSlug = scriptRoutineSlugOf(row.metadata)
            const openConversation = runAlert
                ? () => openRunAlert(runAlert)
                : lostEntry
                  ? vaultRef.current
                      ? () => useWorkspaceSettingsStore.getState().openVault(lostEntry.itemId)
                      : undefined
                  : row.agent_id || fromForeman
                    ? () => openConversationFromNotification({ agentId: row.agent_id, engineAgentId: row.engine_agent_id, engineSessionId: row.engine_session_id, engineRunId: row.engine_run_id, scriptSlug })
                    : undefined
            if (shown && status) {
                useNotificationsStore.getState().announce({
                    id: row.id,
                    agentId: fromForeman ? null : row.agent_id,
                    status,
                    headline: kind === 'error' && !runAlert ? errorHeadline(row, tErrorsRef.current) : message,
                    message,
                    engineSessionId: row.engine_session_id,
                    engineRunId: row.engine_run_id,
                    scriptSlug,
                    createdAt: row.created_at,
                    ...(lostEntry ? { vaultEntry: lostEntry } : {}),
                    ...(runAlert ? { runAlert } : {}),
                })
            }

            if (delivery === 'sound') playNotificationSoundOnce(row.id)
            if (shown || delivery === 'sound') showBrowserNotification({ title, body: message, tag: row.id, icon: iconUrlRef.current, onClick: openConversation, url: notificationUrl(row.id, window.location.origin) })
        },
    })
}

function isWatching(agentId: string | null): boolean {
    if (!agentId || typeof document === 'undefined') return false
    return useBoardStore.getState().selectedAgentId === agentId && document.hasFocus() && document.visibilityState === 'visible'
}
