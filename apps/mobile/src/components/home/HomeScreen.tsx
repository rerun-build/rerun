import { FOREMAN_AGENT_ID, withPinned, type Conversation } from '@rerun/contracts'
import { router, useFocusEffect, useGlobalSearchParams, usePathname, type Href } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import Animated, { FadeIn, FadeOut, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { TrialNotice } from '@/components/billing/TrialNotice'
import { BuddyClock } from '@/components/buddy/motion'
import { readCoworkerPage } from '@/chat/endpoints'
import { HomeBoxes, useFoldedBoxes } from '@/components/boxes/HomeBoxes'
import { preloadGenerals } from '@/chat/preload'
import { detailOf, foremanOnBoard, homeBoxSections, minutesSince, moodStatus, recentCoworkers, coworkerStateOf, suggestedGroup, type HomeCoworker } from '@/components/home/board'
import { SkeletonFade, useBootFill } from '@/components/home/BootFill'
import { GENERAL_PAGE_ID, generalHref, LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { threadHref } from '@/components/chat/threads/thread-navigation'
import { CoworkerRow, HOME_GUTTER } from '@/components/home/CoworkerRow'
import { ForemanRow } from '@/components/home/ForemanRow'
import { HomeBottomBar, bottomBarInset } from '@/components/home/HomeBottomBar'
import { HomeConversations } from '@/components/home/HomeConversations'
import { HomeHeader } from '@/components/home/HomeHeader'
import { HomeSkeleton } from '@/components/home/HomeSkeleton'
import { MachineBanner } from '@/components/home/MachineBanner'
import { useMachineAway } from '@/data/machine-transition'
import { useNotificationPrefs } from '@/data/useNotificationPrefs'
import { RewindBanner } from '@/components/home/RewindBanner'
import { PinnedAvatar, PinnedGrid, usePinnedCell } from '@/components/home/PinnedGrid'
import { SortableGrid } from '@/components/home/SortableGrid'
import { useCoworkerActivities } from '@/components/home/useCoworkerActivities'
import { useForemanLast } from '@/components/home/useForemanLast'
import { useGroupMode } from '@/components/home/useGroupMode'
import { usePinnedAgents } from '@/components/home/usePinnedAgents'
import { useInTab } from '@/components/layout/InTab'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { inboxCount } from '@/components/inbox/inbox'
import { AppText } from '@/components/ui/AppText'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { PillButton } from '@/components/ui/PillButton'
import { loadTranscriptPage } from '@/data/local-cache'
import { useInbox, useUnseenDone } from '@/data/InboxProvider'
import { useBoard } from '@/data/useBoard'
import { useWorkspaceConversations } from '@/data/useWorkspaceConversations'
import { startTiming } from '@/perf/timing'
import { layoutTransition as layout } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'
import { WatchSync } from '@/watch/WatchSync'
import { WidgetSync } from '@/widgets/WidgetSync'
import { foremanLabel, useChiefOfStaff, useForemanName } from '@/data/useForemanName'

// The Home has drawn and settled before anything is read in the background.
const PRELOAD_AFTER_MS = 1500
// How far from its end a list asks for its older conversations.
const OLDER_WITHIN = 600

const nearEnd = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => contentSize.height - contentOffset.y - layoutMeasurement.height < OLDER_WITHIN

// A wide window draws the Home as a sidebar beside the conversation: a tap swaps the conversation
// instead of stacking one more screen, and the row of the open one stays lit.
export function HomeScreen({ sidebar = false }: { sidebar?: boolean }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    // In a tab the search is the bar's own, and the bottom inset is the bar itself; the sidebar of a wide
    // window has no bar and keeps its search at the bottom of the list.
    const inTab = useInTab()
    const bottomRoom = inTab ? spacing.xl : 120
    const { session, me } = useAuth()
    const board = useBoard()
    const inbox = useInbox()
    const unseen = useUnseenDone()
    const [chosenGroup] = useGroupMode(board.state === 'ready' ? suggestedGroup(board.boxes) : undefined)
    const coworkers = board.state === 'ready' ? board.coworkers : null
    const agentIds = useMemo(() => coworkers?.map(coworker => coworker.id) ?? [], [coworkers])
    const conversations = useWorkspaceConversations(chosenGroup === 'conversations', agentIds)
    const group = conversations.state === 'unserved' ? 'recent' : chosenGroup
    const listsConversations = group === 'conversations'
    const [folded, toggleFolded] = useFoldedBoxes()
    const fill = useBootFill(board.state === 'ready')
    const t = useTranslations('mobileHome')

    // A conversation pushed over the Home covers its buddies: they stand still until it is back.
    const covered = useSharedValue(false)
    useFocusEffect(
        useCallback(() => {
            covered.set(false)
            return () => {
                covered.set(true)
            }
        }, [covered])
    )

    const pathname = usePathname()
    const { to } = useGlobalSearchParams<{ to?: string }>()
    const openAgentId = sidebar && pathname.startsWith('/chat/') ? (to ?? FOREMAN_AGENT_ID) : null
    const openPageId = openAgentId ? pathname.slice('/chat/'.length) : null
    const go = (href: Href) => {
        if (!sidebar) return router.push(href)
        if (router.canDismiss()) router.dismissAll()
        router.replace(href)
    }

    const openForeman = () => go({ pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } })

    const foreman = useForemanLast()
    const foremanName = useForemanName()
    const chiefOfStaff = useChiefOfStaff()
    const pins = usePinnedAgents()
    const cell = usePinnedCell()
    const [reordering, setReordering] = useState(false)
    const foremanPinned = pins.pinned.includes(FOREMAN_AGENT_ID)
    // Pinned coworkers have no place among conversations: the Chief of Staff alone stays above them.
    const { pinned, others } = withPinned(board.state === 'ready' ? board.coworkers : [], pins.pinned, board.state === 'ready' && chiefOfStaff ? foremanOnBoard(foreman.running, foremanName) : undefined)
    const sections = board.state === 'ready' && group === 'box' ? homeBoxSections(board.coworkers, others, board.boxes, t('untitledBox')) : []
    const recent = board.state === 'ready' && group === 'recent' ? recentCoworkers(others) : []

    // Once the Home has the hub's rows, the Generals of the coworkers talked to last are read in the
    // background, for the next tap to open at once.
    const coworkersRead = board.state === 'ready' && board.fresh ? board.coworkers : null
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    useEffect(() => {
        if (!coworkersRead || !accessToken || workspaceId === undefined) return
        const timer = setTimeout(() => void preloadGenerals({ accessToken, workspaceId }, coworkersRead), PRELOAD_AFTER_MS)
        return () => clearTimeout(timer)
    }, [coworkersRead, accessToken, workspaceId])

    const open = (coworker: HomeCoworker) => {
        startTiming('chat open', 'chat fresh')
        if (coworker.id === FOREMAN_AGENT_ID) return openForeman()
        go(generalHref(coworker.id, coworker.generalSessionId))
    }

    const isGeneral = (conversation: Conversation) => conversation.kind === 'general'
    const openConversation = (conversation: Conversation) => {
        if (!conversation.id) return
        startTiming('chat open', 'chat fresh')
        go(isGeneral(conversation) ? generalHref(conversation.agentId, conversation.id) : threadHref(conversation.agentId, conversation.id))
    }
    const isOpen = (conversation: Conversation) => openPageId !== null && (openPageId === conversation.id || (openPageId === GENERAL_PAGE_ID && isGeneral(conversation) && openAgentId === conversation.agentId))
    const leaveGone = (conversation: Conversation) => {
        if (isOpen(conversation)) go(generalHref(conversation.agentId, coworkers?.find(coworker => coworker.id === conversation.agentId)?.generalSessionId))
    }
    const coworkerNames = new Map(coworkers?.map(coworker => [coworker.id, coworker.name]))
    const nameOf = (agentId: string) => (agentId === FOREMAN_AGENT_ID ? foremanLabel(foremanName) : (coworkerNames.get(agentId) ?? ''))
    // The Chief of Staff's row is its General: a thread of it that is listed is lit in its place.
    const foremanThreadOpen = listsConversations && conversations.state === 'ready' && conversations.conversations.some(isOpen)

    const warmUp = (coworker: HomeCoworker) => {
        const sessionId = coworker.generalSessionId
        if (!sessionId || !session || !me) return
        const caller = { accessToken: session.access_token, workspaceId: me.workspace.id }
        loadTranscriptPage(caller.workspaceId, sessionId, query => readCoworkerPage(caller, sessionId, query)).catch(() => {})
    }

    const machineAway = useMachineAway()
    const unfolded = sections.filter(section => !folded.includes(section.box.id)).flatMap(section => section.members)
    const activities = useCoworkerActivities(machineAway ? [] : [...recent, ...unfolded])
    const notifications = useNotificationPrefs()
    const togglePin = (coworker: HomeCoworker) => (pins.pinned.includes(coworker.id) ? pins.unpin(coworker.id) : pins.pin(coworker.id))

    // The machine is away: every coworker sleeps, and its line says why.
    const coworkerRow = (coworker: HomeCoworker) => <CoworkerRow coworker={{ id: coworker.id, kind: 'coworker', name: coworker.name, status: machineAway ? 'offline' : moodStatus(coworker) }} state={machineAway ? 'asleep' : coworkerStateOf(coworker, unseen.get(coworker.id))} count={unseen.get(coworker.id) ?? 0} line={machineAway ? t(`machineState.tile.${machineAway}`) : detailOf(coworker, t, unseen.get(coworker.id))} activity={activities.get(coworker.id)} minutesAgo={minutesSince(coworker.latest?.updatedAt)} selected={openAgentId === coworker.id} onPress={() => open(coworker)} onPressIn={() => warmUp(coworker)} pin={{ pinned: pins.pinned.includes(coworker.id), onToggle: () => togglePin(coworker) }} />

    const headerHeight = insets.top + spacing.sm + GLASS_BUTTON_SIZE

    return (
        <BuddyClock resting={covered}>
            <View style={{ flex: 1, backgroundColor: theme.background }}>
                {board.state === 'ready' && <WidgetSync coworkers={board.coworkers} />}
                {board.state === 'ready' && <WatchSync coworkers={board.coworkers} />}
                <ScrollView scrollEnabled={!reordering} onScroll={listsConversations ? event => nearEnd(event) && conversations.loadOlder() : undefined} scrollEventThrottle={100} contentContainerStyle={{ paddingTop: headerHeight + spacing.xl, paddingBottom: insets.bottom + bottomRoom, paddingLeft: pane.left, paddingRight: pane.right }} contentInsetAdjustmentBehavior="never">
                    {board.state === 'ready' && <TrialNotice />}
                    {board.state === 'ready' && <MachineBanner />}
                    {board.state === 'ready' && <RewindBanner />}
                    {board.state === 'loading' && <HomeSkeleton />}

                    {board.state === 'error' && (
                        <View style={{ alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: HOME_GUTTER, paddingTop: spacing.lg }}>
                            <AppText variant="callout" tone="muted">
                                {t('loadFailed')}
                            </AppText>
                            <PillButton label={t('retry')} variant="secondary" onPress={board.reload} />
                        </View>
                    )}

                    <View>
                        {!listsConversations && pinned.length > 0 && (
                            <Animated.View layout={layout} entering={fill.playing ? fill.rowEntering(0) : undefined} style={{ marginTop: spacing.md, marginBottom: spacing.lg }}>
                                {reordering && (
                                    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: HOME_GUTTER, paddingVertical: spacing.sm }}>
                                        <AppText variant="footnote" tone="muted" medium style={{ flex: 1 }}>
                                            {t('pinned.dragToReorder')}
                                        </AppText>
                                        <Pressable onPress={() => setReordering(false)} accessibilityRole="button" hitSlop={10}>
                                            <AppText variant="footnote" medium style={{ color: theme.foreground }}>
                                                {t('pinned.done')}
                                            </AppText>
                                        </Pressable>
                                    </View>
                                )}
                                {reordering ? (
                                    <View style={{ paddingHorizontal: HOME_GUTTER }}>
                                        <SortableGrid items={pinned} columns={cell.columns} cellWidth={cell.width} renderCell={coworker => <PinnedAvatar coworker={coworker} cell={cell} animated={false} />} onReorder={pins.reorder} />
                                    </View>
                                ) : (
                                    <PinnedGrid coworkers={pinned} onOpen={open} onUnpin={coworker => pins.unpin(coworker.id)} onDetails={coworker => router.push({ pathname: '/coworker/[id]', params: { id: coworker.id, name: coworker.name } })} onEdit={pinned.length > 1 ? () => setReordering(true) : undefined} notify={{ ruleOf: notifications.ruleOf, setRule: notifications.setCoworkerRule }} />
                                )}
                            </Animated.View>
                        )}

                        {board.state === 'ready' && chiefOfStaff && (listsConversations || !foremanPinned) && (
                            <Animated.View key="foreman" layout={layout} entering={fill.playing ? fill.rowEntering(0) : FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
                                <ForemanRow last={foreman} selected={openAgentId === FOREMAN_AGENT_ID && !foremanThreadOpen} onPress={openForeman} pin={listsConversations ? undefined : { pinned: false, onToggle: () => pins.pin(FOREMAN_AGENT_ID) }} />
                            </Animated.View>
                        )}

                        {board.state === 'ready' && !listsConversations && board.coworkers.length === 0 && (
                            <AppText variant="callout" tone="muted" style={{ paddingHorizontal: HOME_GUTTER, paddingTop: spacing.lg }}>
                                {t('empty')}
                            </AppText>
                        )}

                        {listsConversations && board.state === 'ready' && <HomeConversations list={conversations} nameOf={nameOf} isOpen={isOpen} onOpen={openConversation} onGone={leaveGone} asleep={!!machineAway} />}

                        {recent.map((coworker, index) => (
                            <Animated.View key={`recent:${coworker.id}`} layout={layout} entering={fill.rowEntering(index + 1)} exiting={FadeOut.duration(120)}>
                                {coworkerRow(coworker)}
                            </Animated.View>
                        ))}

                        {sections.length > 0 && <HomeBoxes sections={sections} fill={fill} collapsed={folded} onToggle={toggleFolded} row={coworkerRow} onOpen={boxId => router.push({ pathname: '/box/[id]', params: { id: boxId } })} />}

                        {fill.playing && <SkeletonFade reveal={fill.reveal} staggered={fill.staggered} />}
                    </View>
                </ScrollView>

                <EdgeFade edge="top" height={headerHeight + spacing.xl} />
                <EdgeFade edge="bottom" height={insets.bottom + (inTab ? spacing.xl : 90)} />
                <Animated.View entering={fill.chromeEntering} pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + spacing.sm, left: topBar.left, right: topBar.right }}>
                    <HomeHeader sidebar={sidebar} inboxCount={inbox.state === 'ready' ? inboxCount(inbox.items) : 0} onInbox={() => router.push('/inbox')} onNewCoworker={() => router.push('/new-coworker')} onFromTemplate={() => router.push('/templates')} onNewBox={() => router.push('/new-box')} />
                </Animated.View>
                {!inTab && (
                    <Animated.View entering={fill.chromeEntering} pointerEvents="box-none" style={{ position: 'absolute', left: pane.left, right: pane.right, bottom: bottomBarInset(insets.bottom) }}>
                        <HomeBottomBar onSearch={() => router.push('/search')} />
                    </Animated.View>
                )}
            </View>
        </BuddyClock>
    )
}
