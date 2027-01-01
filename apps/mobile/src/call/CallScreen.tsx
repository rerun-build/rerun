import { FOREMAN_AGENT_ID, toolActivityOf, toolLabelOf } from '@rerun/contracts'
import { router } from 'expo-router'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Pressable, StatusBar, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { buddyColor } from '@/components/buddy/look'
import { useBuddyLookOf } from '@/components/buddy/looks'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'
import { ThemeScope, useTheme } from '@/theme/theme'
import { brand, fonts, spacing } from '@/theme/tokens'

import { hangUpCall, joinCall, leaveCall, readCalls, useCalls, type LiveCall } from './active-call'
import { changeCallPrefs, useCallPrefs } from './call-prefs'
import { CallLight, Glow, useBuddyMotion, useCallSwell, type CallMoment } from './call-light'
import type { CallState } from './session'

const BUDDY = 148
const HALO = 300
const BUTTON = 60
const HANG_UP = 72

function clock(elapsedMs: number): string {
    const seconds = Math.max(0, Math.floor(elapsedMs / 1000))
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function useClock(since: number | null): string | null {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const tick = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(tick)
    }, [])
    return since === null ? null : clock(now - since)
}

// A round button of the call: frosted at rest, solid when switched on.
function CallButton({ icon, label, onPress, on = false }: { icon: IconName; label: string; onPress: () => void; on?: boolean }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} hitSlop={8} style={({ pressed }) => ({ width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.foreground : theme.input, opacity: pressed ? 0.7 : 1 })}>
            <Icon name={icon} size={Math.round(BUTTON * 0.4)} color={on ? theme.background : theme.foreground} />
        </Pressable>
    )
}

function HangUp({ label, onPress }: { label: string; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={({ pressed }) => ({ width: HANG_UP, height: HANG_UP, borderRadius: HANG_UP / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.destructive, opacity: pressed ? 0.8 : 1 })}>
            <Icon name="phone" size={Math.round(HANG_UP * 0.42)} color={theme.destructiveForeground} style={{ transform: [{ rotate: '135deg' }] }} />
        </Pressable>
    )
}

// The sentence of the moment, its words lit as they are said: the coworker's while it answers, the
// caller's own while they talk.
function Captions({ state }: { state: CallState }) {
    const theme = useTheme()
    const speaking = state.phase === 'speaking' && state.saying
    // The caller's words stay up while the coworker thinks: they are the sign it heard them right.
    const text = speaking ? state.saying : state.phase === 'listening' || state.phase === 'thinking' ? state.heard : ''
    if (!text) return null
    const words = text.split(' ')
    const lit = speaking ? state.spokenWords : words.length
    const style = { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 29, textAlign: 'center' as const }
    return (
        <Animated.View key={speaking ? `say-${text}` : 'heard'} entering={FadeIn.duration(260)} exiting={FadeOut.duration(160)}>
            <Text style={style} numberOfLines={4}>
                <Text style={{ color: speaking ? theme.foreground : brand.soft }}>{words.slice(0, lit).join(' ')}</Text>
                <Text style={{ color: theme.mutedForeground, opacity: 0.45 }}>
                    {lit > 0 && lit < words.length ? ' ' : ''}
                    {words.slice(lit).join(' ')}
                </Text>
            </Text>
        </Animated.View>
    )
}

function CallBody({ call, agentId, name }: { call: LiveCall; agentId: string; name: string }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.call')
    const tTools = useTranslations('tools')
    const tMessages = useTranslations('mobileChat.messages')
    const { session } = call
    const state = useSyncExternalStore(session.subscribe, session.getSnapshot)
    const prefs = useCallPrefs()
    const foreman = agentId === FOREMAN_AGENT_ID
    const look = useBuddyLookOf(agentId)
    const moment: CallMoment = state.phase === 'blocked' ? 'listening' : state.phase
    const own = foreman ? brand.base : buddyColor(agentId, look)
    const colors: Record<CallMoment, readonly string[]> = {
        ringing: [theme.info, brand.soft, brand.base],
        listening: [brand.soft, brand.base, theme.info],
        thinking: [theme.warning, theme.attention, brand.soft],
        speaking: [own, brand.base, theme.info],
    }
    const swell = useCallSwell(moment)
    const followRef = useRef(swell.follow)
    useEffect(() => {
        followRef.current = swell.follow
    })
    useEffect(() => {
        session.onLevel(level => followRef.current(level))
        return () => session.onLevel(null)
    }, [session])
    const buddyMotion = useBuddyMotion(swell.buddy)
    const haloStyle = useAnimatedStyle(() => ({ transform: [{ scale: 0.85 + swell.light.get() * 0.35 }], opacity: 0.35 + swell.light.get() * 0.4 }))
    const elapsed = useClock(state.pickedUpAt)

    const hangUp = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
        hangUpCall()
    }

    const status = state.problem
        ? t(state.problem)
        : state.muted && state.phase === 'listening'
          ? t('muted')
          : state.phase === 'ringing'
            ? t('calling')
            : state.phase === 'listening'
              ? t('listening')
              : state.phase === 'speaking'
                ? t('speaking')
                : state.tool
                  ? (toolActivityOf(state.tool.name, state.tool.input, tTools) ?? tMessages('runningTool', { tool: toolLabelOf(state.tool.name, state.tool.input, tTools) }))
                  : t('thinking')

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <StatusBar barStyle="light-content" />
            <CallLight moment={moment} colors={colors} swell={swell.light} />
            <View style={{ flex: 1, paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.lg, paddingHorizontal: spacing.xl }}>
                <View style={{ alignItems: 'center', gap: 2 }}>
                    <AppText variant="headline" numberOfLines={1}>
                        {name}
                    </AppText>
                    <AppText variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                        {elapsed ?? ' '}
                    </AppText>
                </View>
                <Pressable onPress={() => session.interrupt()} accessibilityRole="button" accessibilityLabel={t('interrupt')} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xl, minHeight: BUDDY }}>
                    <View style={{ width: BUDDY, height: BUDDY, alignItems: 'center', justifyContent: 'center' }}>
                        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: HALO, height: HALO, alignItems: 'center', justifyContent: 'center' }, haloStyle]}>
                            <Glow color={colors[moment][0]!} size={HALO} opacity={0.55} />
                        </Animated.View>
                        <Animated.View style={buddyMotion}>{foreman ? <ForemanOrb size={BUDDY * 0.8} state={moment === 'thinking' ? 'thinking' : 'idle'} /> : <AgentBuddy agentId={agentId} size={BUDDY} mood={moment === 'thinking' ? 'working' : 'idle'} />}</Animated.View>
                    </View>
                    <AppText variant="callout" tone={state.problem ? 'destructive' : 'muted'} numberOfLines={2} style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                        {status}
                    </AppText>
                </Pressable>
                <View style={{ minHeight: 120, justifyContent: 'flex-end', marginBottom: spacing.xl }}>{prefs.captions && <Captions state={state} />}</View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xxl }}>
                    <CallButton icon="mic" label={state.muted ? t('unmute') : t('mute')} on={state.muted} onPress={() => session.setMuted(!state.muted)} />
                    <HangUp label={t('end')} onPress={hangUp} />
                    <CallButton icon={prefs.captions ? 'captions-fill' : 'captions'} label={prefs.captions ? t('hideCaptions') : t('showCaptions')} on={prefs.captions} onPress={() => changeCallPrefs(current => ({ ...current, captions: !current.captions }))} />
                </View>
            </View>
        </View>
    )
}

function leaveCallScreen(): void {
    if (router.canGoBack()) router.back()
    else router.replace('/')
}

// The call this screen shows, placed or joined when it opens: the car may already be on it. Leaving the
// screen leaves the call, which goes on while the car still shows it.
function usePhoneCall(agentId: string, name: string): LiveCall | null {
    const { placed, live } = useCalls()
    const joined = useRef<number | null>(null)
    useLayoutEffect(() => {
        joined.current = joinCall('phone', agentId, name)
        return () => {
            joined.current = null
            leaveCall('phone')
        }
    }, [agentId, name])
    // Hung up from anywhere (this screen, the lock screen, the car), or replaced by a call from the car.
    useEffect(() => {
        if (joined.current !== null && readCalls().placed?.id !== joined.current) leaveCallScreen()
    }, [placed])
    const current = live && placed?.agentId === agentId && live.id === placed.id ? live : null
    // Hung up, the call stays drawn while the screen slides away.
    const [last, setLast] = useState<LiveCall | null>(null)
    if (current && current !== last) setLast(current)
    return current ?? last
}

// A call is dark whatever the phone's appearance: the light along its edge needs the night.
export function CallScreen({ agentId, name }: { agentId: string; name: string }) {
    const call = usePhoneCall(agentId, name)
    return (
        <ThemeScope scheme="dark">
            <CallFrame>{call && <CallBody key={call.id} call={call} agentId={agentId} name={name} />}</CallFrame>
        </ThemeScope>
    )
}

// The night behind the call, already there for the frame before its session starts.
function CallFrame({ children }: { children: ReactNode }) {
    const theme = useTheme()
    return <View style={{ flex: 1, backgroundColor: theme.background }}>{children}</View>
}
