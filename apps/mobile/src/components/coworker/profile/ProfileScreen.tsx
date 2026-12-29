import { isPlanLimitedReason } from '@rerun/contracts'
import { useCallback, useRef, type ReactNode } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { ErrorCard, useErrorCardActions } from '@/components/chat/ErrorCard'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { GlassButton } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon, type IconName } from '@/components/ui/Icon'
import { UnreadDot } from '@/components/ui/UnreadDot'
import { webHost } from '@/config/environment'
import { useAgentModels } from '@/data/useAgentModels'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'
import { router, useFocusEffect, useNavigation, useRoute } from 'expo-router'

import { CoworkerEmailLine } from '../CoworkerEmailLine'
import { RenamableName } from '../CoworkerHero'
import type { CoworkerProfile } from './profile-context'
import { ProfileTabs } from './ProfileTabs'

const DISC = 120
const BUDDY = 100
const PENCIL = 34
const ACTION_HEIGHT = 64

type ProfileTranslator = ReturnType<typeof useTranslations<'mobileCoworker.profile'>>

// One line under the name: the Box, then how it is doing. Waiting for you is the one violet dot.
function StateLine({ profile }: { profile: CoworkerProfile }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.profile')
    const agent = profile.view?.agent
    const state = stateOf(profile, t)
    const lead = profile.isForeman ? null : profile.boxName
    if (!lead && !state) return null
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, maxWidth: '100%' }}>
            {agent?.status === 'waiting_human' && !profile.switchedOff && <UnreadDot />}
            {lead ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <Icon name="layers" size={14} color={theme.mutedForeground} />
                    <AppText variant="callout" tone="muted" numberOfLines={1}>
                        {lead}
                    </AppText>
                </View>
            ) : null}
            {lead && state ? (
                <AppText variant="callout" tone="muted">
                    ·
                </AppText>
            ) : null}
            {state ? (
                <AppText variant="callout" tone={state.tone === 'destructive' ? 'destructive' : state.tone === 'strong' ? 'default' : 'muted'} medium={state.tone === 'strong'} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {state.text}
                </AppText>
            ) : null}
        </View>
    )
}

function stateOf(profile: CoworkerProfile, t: ProfileTranslator): { text: string; tone: 'muted' | 'strong' | 'destructive' } | null {
    const agent = profile.view?.agent
    if (!agent) return null
    if (profile.switchedOff) return { text: isPlanLimitedReason(agent.disabledReason) ? t('paused') : t('off'), tone: 'muted' }
    if (agent.status === 'waiting_human') return { text: t('waiting'), tone: 'strong' }
    if (agent.status === 'working') return { text: t('working'), tone: 'muted' }
    if (agent.status === 'error') return { text: t('error'), tone: 'destructive' }
    return null
}

function Hero({ profile }: { profile: CoworkerProfile }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.details')
    const status = profile.switchedOff ? 'offline' : (profile.view?.agent.status ?? 'idle')
    const disc = (
        <GlassSurface glassEffectStyle="regular" style={{ width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: 'center', justifyContent: 'center' }}>
            {profile.isForeman ? <ForemanOrb size={BUDDY} state={status === 'working' ? 'thinking' : 'idle'} /> : <CoworkerFace coworker={{ id: profile.agentId, kind: 'coworker', status }} size={BUDDY} />}
        </GlassSurface>
    )
    const editable = !profile.isForeman && !profile.lock.locked
    return (
        <View style={{ alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xl }}>
            {editable ? (
                <Pressable testID="change-look" accessibilityRole="button" accessibilityLabel={t('appearance')} onPress={profile.openLook} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1, marginBottom: spacing.sm })}>
                    {disc}
                    <View style={{ position: 'absolute', end: -4, bottom: -2, width: PENCIL, height: PENCIL, borderRadius: PENCIL / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }}>
                        <Icon name="pencil" size={15} color={theme.foreground} />
                    </View>
                </Pressable>
            ) : (
                <View style={{ marginBottom: spacing.sm }}>{disc}</View>
            )}
            <RenamableName name={profile.name} canRename={!profile.lock.locked} onRename={profile.rename} />
            <StateLine profile={profile} />
            {profile.email?.address ? <CoworkerEmailLine agentId={profile.agentId} email={{ ...profile.email, address: profile.email.address }} /> : null}
        </View>
    )
}

function ActionTile({ label, spoken, symbol, onPress }: { label: string; spoken: string; symbol: IconName; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={({ pressed }) => ({ flex: 1, height: ACTION_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: theme.card, opacity: pressed ? 0.7 : 1 })}>
            <Icon name={symbol} size={22} color={theme.foreground} />
            <AppText variant="footnote" medium numberOfLines={1}>
                {label}
            </AppText>
        </Pressable>
    )
}

// Chat, Call and Share, like the tiles of a contact card of iOS. The Chief of Staff has no page to share.
function Actions({ profile }: { profile: CoworkerProfile }) {
    const t = useTranslations('mobileCoworker.profile')
    const tDetails = useTranslations('mobileCoworker.details')
    const tShare = useTranslations('mobileCoworker.share')
    return (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <ActionTile label={t('chat')} spoken={t('chatWith', { name: profile.name })} symbol="message-circle" onPress={profile.chat} />
            {profile.call && <ActionTile label={t('call')} spoken={t('callName', { name: profile.name })} symbol="phone" onPress={profile.call} />}
            {!profile.isForeman && <ActionTile label={tDetails('share')} spoken={tShare('title', { name: profile.name })} symbol="share" onPress={() => router.push({ pathname: '/coworker/[id]/share', params: { id: profile.agentId } })} />}
        </View>
    )
}

// The page of one tab of a coworker's card: its face, its name and how it is doing, Chat and Call,
// what went wrong, the tabs, then the tab itself. A tab opened from another starts scrolled where the
// last one was, up to its tabs, so they stay under the finger.
export function ProfileScreen({ profile, children }: { profile: CoworkerProfile; children: ReactNode }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { height } = useWindowDimensions()
    const pane = usePaneInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    const navigation = useNavigation()
    const scroll = useRef<ScrollViewInstance>(null)
    const t = useTranslations('mobileCoworker.details')
    const tAccess = useTranslations('mobileCoworker.access')
    const { models } = useAgentModels(profile.agentId)
    const lastError = profile.switchedOff ? null : (profile.view?.lastError ?? null)
    const errorActions = useErrorCardActions(profile.agentId, models, 'profile')
    const { tabScrollRef } = profile

    const tab = useRoute().name
    const paddingTop = insets.top + spacing.xs
    const paddingBottom = insets.bottom + spacing.xl

    // A tab mounted by the switch is not laid out yet when it scrolls, and iOS leaves it short of the
    // target (14 pt): the target is applied again as its layout lands, until the finger takes over.
    const settling = useRef(false)
    const settle = useCallback(() => {
        if (!settling.current) return
        const shared = tabScrollRef.current
        scroll.current?.scrollTo({ y: Math.min(shared.offset, shared.tabsY), animated: false })
    }, [tabScrollRef])
    const release = () => {
        settling.current = false
    }

    // Back from a page pushed over this tab, the scroll view kept its place: only a tab switch moves it.
    useFocusEffect(
        useCallback(() => {
            const shared = tabScrollRef.current
            if (shared.tab === tab) return
            shared.tab = tab
            settling.current = true
            settle()
        }, [tabScrollRef, tab, settle])
    )

    // The throttled scroll events can miss where a fling comes to rest: its end is kept too.
    const rememberOffset = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (!navigation.isFocused() || settling.current) return
        tabScrollRef.current.tab = tab
        tabScrollRef.current.offset = event.nativeEvent.contentOffset.y
    }

    return (
        <ScrollView
            ref={scroll}
            style={{ backgroundColor: theme.background }}
            scrollEventThrottle={32}
            onLayout={settle}
            onContentSizeChange={settle}
            onScrollBeginDrag={release}
            onScrollToTop={release}
            onScroll={rememberOffset}
            onScrollEndDrag={rememberOffset}
            onMomentumScrollEnd={rememberOffset}
            contentContainerStyle={{ paddingTop, paddingBottom, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right, gap: spacing.xl }}
        >
            <View style={{ flexDirection: 'row', marginLeft: topBar.left - pane.left, marginRight: topBar.right - pane.right }}>
                <GlassButton symbol="chevron-left" label={t('back')} onPress={profile.back} />
            </View>
            <Hero profile={profile} />
            <Actions profile={profile} />
            {profile.lock.reason ? (
                <AppText variant="footnote" tone="muted" style={{ textAlign: 'center', marginTop: -spacing.md }}>
                    {tAccess(profile.lock.reason, { host: webHost })}
                </AppText>
            ) : null}
            {lastError ? (
                <ErrorCard
                    message={lastError.message}
                    retryLabel={t('openConversation')}
                    onRetry={() => router.push({ pathname: '/chat/[id]', params: { id: lastError.conversationId, to: profile.agentId } })}
                    {...errorActions}
                    onSwitchModel={() => router.push({ pathname: '/model', params: { agent: profile.agentId } })}
                    onClear={profile.clearError}
                />
            ) : null}
            {/* At least a screen under the tabs, so a short tab can still scroll them up where the last one left them. */}
            <View
                style={{ minHeight: height - paddingTop - paddingBottom, gap: spacing.xl }}
                onLayout={event => {
                    tabScrollRef.current.tabsY = event.nativeEvent.layout.y - paddingTop
                    settle()
                }}
            >
                <ProfileTabs />
                {children}
            </View>
        </ScrollView>
    )
}
