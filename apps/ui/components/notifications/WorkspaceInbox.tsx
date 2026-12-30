'use client'

import { InboxSurface, type ChiefOfStaffRecap, type InboxAnnouncement, type InboxEntry } from '@rerun/ui/inbox'
import { Button } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { InboxDetailCard } from '@/components/notifications/InboxDetailCard'
import { InboxMarkAllMenu } from '@/components/notifications/InboxMarkAllMenu'
import { InboxPeekCard } from '@/components/notifications/InboxPeekCard'
import { InboxQuickReply } from '@/components/notifications/InboxQuickReply'
import { ActOnSystemMessageContext, InboxRowDecision } from '@/components/notifications/InboxRowDecision'
import { SystemMessageDetail } from '@/components/notifications/SystemMessageDetail'
import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { useHeldRevision } from '@/components/notifications/PendingRequestPeekBody'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useChiefOfStaffRecap } from '@/hooks/useChiefOfStaffRecap'
import { useInboxAnnouncer } from '@/hooks/useInboxAnnouncer'
import { useInboxItems, type InboxItem } from '@/hooks/useInboxItems'
import { useInboxPeek, type InboxPeekTarget } from '@/hooks/useInboxPeek'
import { InboxRowPeeksContext, useInboxRowPeeks } from '@/hooks/useInboxRowPeeks'
import { hasQuickReply } from '@/hooks/useQuickReplyPass'
import { useTabSignals } from '@/hooks/useTabSignals'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import type { SessionStatus } from '@/lib/board/types'
import { PEEK_STATUSES } from '@/lib/chat/pending-request-peek'
import { ArrowRight } from '@/lib/icons'
import { SYSTEM_STATUS, type AnnouncedNotification } from '@/lib/notifications/announcement'
import { inboxCount } from '@/lib/notifications/inbox-count'
import { openConversationFromNotification } from '@/lib/notifications/open-conversation'
import { markInboxItemRead, markInboxItemsRead, openForemanConversation, openInboxItem, openMention } from '@/lib/notifications/open-inbox-item'
import { openRunAlert } from '@/lib/notifications/open-run-alert'
import { actOnSystemMessage } from '@/lib/notifications/system-destination'
import { systemSenderOf } from '@/lib/notifications/system-message'
import { useBoardStore } from '@/stores/board.store'
import { selectHasEntries, useChangelogStore } from '@/stores/changelog.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { firstNameOf, FOREMAN_AGENT_ID, needsYou, SYSTEM_SENDER_NAME, waitsOnYou, type SystemMessage } from '@rerun/contracts'

// What « Mark notifications as read » takes: a conversation that started waiting on an answer since the menu opened stays.
const INFORMATIVE_STATUSES: ReadonlySet<SessionStatus> = new Set([...ATTENTION_STATUSES].filter(status => !needsYou(status)))
const markInformativeRead = (items: InboxItem[]) => markInboxItemsRead(items, INFORMATIVE_STATUSES)

const systemEntryOf = (message: SystemMessage, hasNews: boolean): InboxEntry => ({ id: message.id, agentId: '', agentName: SYSTEM_SENDER_NAME, status: SYSTEM_STATUS, title: message.title, message: message.message, updatedAt: message.createdAt, system: systemSenderOf(message, hasNews) })

type Peek = { entry: InboxEntry; target: InboxPeekTarget; engineRunId: string | null }

type View = null | 'hub' | 'quickReply' | { notification: AnnouncedNotification } | { peek: Peek }

/** What waits on the person, every coworker in one list: a pill in the board's bottom-left corner, or a row at the top of the Simple view's list. */
export function WorkspaceInbox({ trigger = 'pill' }: { trigger?: 'pill' | 'row' }) {
    const t = useTranslations('notifications.inbox')
    const tMentionCopy = useTranslations('notifications.inbox.mention')
    const onEngine = useForemanStore(state => state.surface === 'engine')
    const agents = useBoardStore(s => s.agents)
    const hydrated = useBoardStore(s => s.hydrated)
    const vault = useWorkspaceFeature('vault')
    const { items: feed, sessions } = useInboxItems()
    // Finished runs and heads-ups only wait to be read: they stay on the coworker's line and in its conversation.
    const items = useMemo(() => feed.filter(item => waitsOnYou(item.status)), [feed])
    const recap = useChiefOfStaffRecap(feed)
    // Until its notification is read, a row may well be someone else's: it waits rather than flashes.
    const reasonsLoaded = sessions.every(s => s.reason !== undefined)

    const shown = onEngine
    useTabSignals(shown ? inboxCount(items) : 0)

    const [view, setView] = useState<View>(null)
    // Kept in its store: a click on the message of the browser, or a link, opens it here too.
    const message = useSystemMessagesStore(s => s.opened)
    const openMessage = useSystemMessagesStore(s => s.open)
    const hasNews = useChangelogStore(selectHasEntries)
    const [menuBusy, setMenuBusy] = useState(false)
    const rowPeeks = useInboxRowPeeks(items, view === 'hub')
    const [pulse, setPulse] = useState(0)
    const seenIds = useRef<Set<string> | null>(null)
    const idKey = useMemo(() => items.map(i => i.id).join(','), [items])
    useEffect(() => {
        if (!hydrated || !reasonsLoaded) return
        const ids = idKey ? idKey.split(',') : []
        const seen = seenIds.current
        if (seen && ids.some(id => !seen.has(id))) setPulse(value => value + 1)
        seenIds.current = new Set(ids)
    }, [hydrated, reasonsLoaded, idKey])

    const arrivals = useNotificationsStore(s => s.arrivals)
    const { current, dismiss, setHeld } = useInboxAnnouncer(arrivals, view !== null || message !== null)

    const show = useCallback(
        (next: View) => {
            if (next !== null) dismiss()
            openMessage(null)
            setView(next)
        },
        [dismiss, openMessage]
    )

    // The notification says what arrived; its row in the feed, once loaded, carries the session it belongs to.
    const rowOf = useCallback(
        (notification: AnnouncedNotification) => feed.find(i => !i.mention && i.agentId === notification.agentId && i.engineSessionId !== null && i.engineSessionId === notification.engineSessionId),
        [feed]
    )
    // A request answered elsewhere takes its announcement with it, once its row has been seen waiting:
    // the row of a fresh announcement may not be loaded yet.
    const announcedRequest = current && current.bundled === 1 && PEEK_STATUSES.has(current.notification.status) ? current.notification : null
    const announcedWaits = announcedRequest ? PEEK_STATUSES.has(rowOf(announcedRequest)?.status ?? '') : false
    const seenWaiting = useRef<string | null>(null)
    useEffect(() => {
        if (!announcedRequest) return
        if (announcedWaits) seenWaiting.current = announcedRequest.id
        else if (seenWaiting.current === announcedRequest.id) dismiss()
    }, [announcedRequest, announcedWaits, dismiss])

    const entryOf = useCallback(
        (notification: AnnouncedNotification): InboxEntry => {
            if (notification.system) return systemEntryOf(notification.system, hasNews)
            return {
                ...(notification.mention && { actor: { name: notification.mention.authorName, avatarUrl: feed.find(item => item.mention?.id === notification.mention?.id)?.actor?.avatarUrl ?? null } }),
                id: notification.id,
                agentId: notification.agentId ?? '',
                agentName: notification.vaultEntry?.app ?? notification.runAlert?.name ?? agents.find(a => a.id === notification.agentId)?.name ?? t('unknownCoworker'),
                status: notification.status,
                title: notification.mention ? tMentionCopy('title', { name: firstNameOf(notification.mention.authorName) }) : (rowOf(notification)?.title ?? ''),
                message: notification.headline,
                updatedAt: notification.createdAt,
            }
        },
        [agents, rowOf, t, tMentionCopy, feed, hasNews]
    )

    const announcement = useMemo<InboxAnnouncement | null>(
        () => (current ? { key: `${current.notification.id}-${current.bundled}`, item: entryOf(current.notification), bundled: current.bundled, loud: current.loud } : null),
        [current, entryOf]
    )
    const openAnnouncement = useCallback(() => {
        if (!current) return
        const { notification } = current
        if (current.bundled > 1) return show('hub')
        if (notification.system) {
            show(null)
            dismiss()
            return openMessage(notification.system)
        }
        if (notification.mention) {
            show(null)
            return openMention(notification.mention)
        }
        if (notification.vaultEntry && vault) {
            show(null)
            return useWorkspaceSettingsStore.getState().openVault(notification.vaultEntry.itemId)
        }
        if (notification.runAlert) {
            show(null)
            return openRunAlert(notification.runAlert)
        }
        if (notification.agentId && PEEK_STATUSES.has(notification.status)) {
            return show({ peek: { entry: entryOf(notification), target: { agentId: notification.agentId, sessionId: rowOf(notification)?.id ?? null, engineSessionId: notification.engineSessionId }, engineRunId: notification.engineRunId } })
        }
        show({ notification })
    }, [current, show, dismiss, openMessage, entryOf, rowOf, vault])

    const openItem = useCallback((item: InboxItem) => {
        setView(null)
        openInboxItem(item)
    }, [])
    const act = useCallback(
        (acted: SystemMessage) => {
            show(null)
            actOnSystemMessage(acted)
        },
        [show]
    )
    // Read once opened: the Chief of Staff's conversation does not clear a heads-up on its own.
    const openRecap = useCallback((opened: ChiefOfStaffRecap) => {
        setView(null)
        markInboxItemRead({ id: opened.id })
        openForemanConversation(opened.id)
    }, [])
    const openPeekConversation = useCallback((peek: Peek) => {
        setView(null)
        const { agentId, sessionId, engineSessionId } = peek.target
        if (agentId === FOREMAN_AGENT_ID && sessionId) return openForemanConversation(sessionId)
        if (!sessionId) return void openConversationFromNotification({ agentId, engineSessionId, engineRunId: peek.engineRunId })
        const board = useBoardStore.getState()
        board.focusAgentOnBoard(agentId, 'chat')
        board.setPendingOpenSession({ agentId, sessionId, runId: peek.engineRunId })
    }, [])
    const openItemConversation = useCallback(
        (item: InboxItem) => openPeekConversation({ entry: item, target: { agentId: item.agentId, sessionId: item.id, engineSessionId: item.engineSessionId }, engineRunId: null }),
        [openPeekConversation]
    )
    const canQuickReply = useMemo(() => hasQuickReply(items), [items])
    const openSettings = useCallback(() => {
        setView(null)
        useNotificationsStore.getState().openNotifications()
    }, [])

    if (!shown) return null

    const quickReplying = view === 'quickReply'
    const peeking = quickReplying || (view !== null && view !== 'hub' && 'peek' in view)
    // The peek card holds a widget and the thread around it: wider than the plain detail, never wider
    // than the board it sits on, which the chat column narrows on a tablet.
    const listWidth = trigger === 'row' ? 'w-[min(24rem,calc(100vw-1.5rem))]' : 'w-[min(24rem,calc(100cqw-2rem))]'
    const detailClassName = message ? listWidth : peeking ? (trigger === 'row' ? 'w-[min(26rem,calc(100vw-1.5rem))]' : 'w-[min(420px,calc(100cqw-2rem))]') : trigger === 'row' ? 'w-[min(22rem,calc(100vw-1.5rem))]' : undefined

    let detail: ReactNode = null
    let detailKey: string | undefined
    if (message) {
        const sender = systemSenderOf(message, hasNews)
        detailKey = message.id
        detail = (
            <SystemMessageDetail
                entry={systemEntryOf(message, hasNews)}
                sender={sender}
                onAct={sender.action ? () => act(message) : undefined}
                onDismiss={() => {
                    show(items.length > 1 ? 'hub' : null)
                    useSystemMessagesStore.getState().markRead([message.id])
                }}
                onBack={() => show('hub')}
                onClose={() => show(null)}
            />
        )
    } else if (view === 'quickReply') {
        detailKey = 'quick-reply'
        detail = <InboxQuickReply items={items} anchor={trigger === 'row' ? 'top' : 'bottom'} onBack={() => setView('hub')} onClose={() => setView(null)} onOpenConversation={openItemConversation} />
    } else if (view !== null && view !== 'hub' && 'peek' in view) {
        const { peek } = view
        detailKey = peek.entry.id
        detail = (
            <InboxPeek
                key={peek.entry.id}
                peek={peek}
                items={items}
                anchor={trigger === 'row' ? 'top' : 'bottom'}
                onClose={() => setView(null)}
                onBack={() => setView('hub')}
                onOpenConversation={() => openPeekConversation(peek)}
            />
        )
    } else if (view !== null && view !== 'hub') {
        const { notification } = view
        const row = rowOf(notification)
        const { agentId, engineSessionId, engineRunId, scriptSlug } = notification
        detailKey = notification.id
        detail = (
            <InboxDetailCard
                entry={entryOf(notification)}
                message={notification.message}
                total={items.length}
                onClose={() => setView(null)}
                onBack={() => setView('hub')}
                onSeeAll={() => setView('hub')}
                onOpenConversation={
                    agentId
                        ? () => {
                              setView(null)
                              void openConversationFromNotification({ agentId, engineSessionId, engineRunId, scriptSlug })
                          }
                        : undefined
                }
                onMarkRead={
                    row
                        ? () => {
                              markInboxItemRead(row)
                              setView(null)
                          }
                        : undefined
                }
            />
        )
    }

    return (
        <InboxRowPeeksContext value={rowPeeks}>
            <ActOnSystemMessageContext value={act}>
                <InboxSurface
                    items={items}
                    open={view === 'hub' && !message}
                    onOpenChange={open => show(open ? 'hub' : null)}
                    pulse={pulse}
                    onOpenItem={openItem}
                    recap={recap}
                    onOpenRecap={openRecap}
                    recapBand={<ShaderBand colors={BRAND_BAND_COLORS} fade={false} />}
                    RowDecision={InboxRowDecision}
                    onOpenSettings={openSettings}
                    announcement={announcement}
                    onAnnouncementClick={openAnnouncement}
                    onAnnouncementHoldChange={setHeld}
                    // A half-written answer is not lost to a click elsewhere, nor to a portaled picker or tooltip, nor the mark-all menu and its confirmation.
                    keepOpen={peeking || menuBusy}
                    onMarkRead={markInboxItemRead}
                    headerAction={<InboxMarkAllMenu items={items} onMarkRead={markInformativeRead} onClearAll={markInboxItemsRead} onBusyChange={setMenuBusy} />}
                    detail={detail}
                    detailKey={detailKey}
                    trigger={trigger}
                    detailClassName={detailClassName}
                    footerAction={
                        canQuickReply ? (
                            <Button size="xs" variant="outline" onClick={() => setView('quickReply')} className="rounded-full">
                                {t('quickReply.start')}
                                <ArrowRight className="size-3" />
                            </Button>
                        ) : null
                    }
                    // Dropped from the top of the list, the card may reach over the chat, never past the window.
                    // Risen from the board's corner, never wider than the board, which the chat column narrows on a tablet.
                    {...(trigger === 'row' ? { resizable: false, listMaxHeight: 'min(28rem, calc(100dvh - 14rem))', cardClassName: listWidth } : { cardClassName: listWidth })}
                />
            </ActOnSystemMessageContext>
        </InboxRowPeeksContext>
    )
}

// The live row of the conversation a card shows: an announcement only knows the engine's session. A
// teammate's mention in that same conversation is a row of its own, which never moves with the request.
function rowOfTarget(items: InboxItem[], { agentId, sessionId, engineSessionId }: InboxPeekTarget) {
    const conversations = items.filter(item => !item.sessionIds && !item.mention)
    return (sessionId !== null ? conversations.find(item => item.id === sessionId) : undefined) ?? (engineSessionId !== null ? conversations.find(item => item.agentId === agentId && item.engineSessionId === engineSessionId) : undefined)
}

function InboxPeek({ peek, items, anchor, onClose, onBack, onOpenConversation }: { peek: Peek; items: InboxItem[]; anchor: 'bottom' | 'top'; onClose: () => void; onBack: () => void; onOpenConversation: () => void }) {
    // The request is read again each time its row moves or leaves the list, so one answered elsewhere
    // (the chat, another tab, a teammate) closes the card.
    const row = rowOfTarget(items, peek.target)
    const [busy, setBusy] = useState(false)
    const [readAt, followRevision] = useHeldRevision(row ? `${row.status}@${row.updatedAt}` : 'gone')
    followRevision(busy)
    const { peek: state, answer, decide } = useInboxPeek(peek.target, true, readAt)
    return <InboxPeekCard entry={peek.entry} peek={state} anchor={anchor} onAnswer={answer} onDecide={decide} onClose={onClose} onBack={onBack} onOpenConversation={onOpenConversation} onBusyChange={setBusy} />
}
