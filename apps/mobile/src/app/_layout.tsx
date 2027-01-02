import { useFonts } from 'expo-font'
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useState } from 'react'
import { Platform, StatusBar } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { AuthProvider, useAuth } from '@/auth/AuthProvider'
import { CallHost } from '@/call/CallHost'
import { CarHost, CarSignedOut } from '@/car/CarHost'
import { BuddyClock } from '@/components/buddy/motion'
import { WhatsNewWatch } from '@/components/changelog/WhatsNewWatch'
import { LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { RETURNING } from '@/components/chat/threads/thread-navigation'
import { SecondFactor } from '@/components/auth/SecondFactor'
import { AiConsent } from '@/components/consent/AiConsent'
import { HolidayTheme } from '@/components/festive/festive'
import { NoPlan } from '@/components/home/NoPlan'
import { AppLockGate } from '@/components/lock/AppLockGate'
import { useIsSplit } from '@/components/layout/PaneSize'
import { sheetOptions } from '@/components/layout/sheet-options'
import { SplitShell } from '@/components/layout/SplitShell'
import { WaitlistNotice } from '@/components/onboarding/notices'
import { Onboarding } from '@/components/onboarding/Onboarding'
import { OnboardingShell } from '@/components/onboarding/OnboardingShell'
import { useOnboardingRoute } from '@/components/onboarding/useOnboardingRoute'
import { PlanNudgeWatch } from '@/components/plan-nudge/PlanNudgeWatch'
import { SystemDialogHost } from '@/components/ui/system-dialogs'
import { UpdateRequired } from '@/components/update/UpdateRequired'
import { useUpdateRequired } from '@/components/update/useUpdateRequired'
import { useWelcomeStage } from '@/components/welcome/useWelcomeStage'
import { WelcomeBackHost } from '@/components/welcome/WelcomeBackHost'
import { MediaViewerHost } from '@/components/viewer/MediaViewerHost'
import { CoworkerLooks } from '@/data/CoworkerLooks'
import { InboxProvider } from '@/data/InboxProvider'
import { I18nProvider } from '@/i18n/I18nProvider'
import { AcceptHeldInvite } from '@/invites/AcceptHeldInvite'
import { useAiConsent } from '@/lib/ai-consent'
import { posthog } from '@/lib/analytics'
import { useAppLockLoaded } from '@/lib/app-lock'
import '@/notifications/background-pushes'
import { OpenPushTarget, usePushTarget, useShortcutTarget } from '@/notifications/PushRouting'
import { FrameMonitor } from '@/perf/FrameMonitor'
import { PERF_LOG } from '@/perf/timing'
import { OpenStartRoute } from '@/lib/start-route'
import { useAppearanceLoaded } from '@/theme/appearance'
import { ReducedMotionOverride } from '@/theme/ReducedMotionOverride'
import { useColorSchemeName } from '@/theme/theme'
import { brand, palette } from '@/theme/tokens'
import '@/watch/requests'

SplashScreen.preventAutoHideAsync()
SplashScreen.setOptions({ fade: true, duration: 250 })

function App() {
    const [fontsLoaded] = useFonts({
        'Inter-Regular': require('@/assets/fonts/Inter-Regular.ttf'),
        'Inter-Medium': require('@/assets/fonts/Inter-Medium.ttf'),
        'Inter-SemiBold': require('@/assets/fonts/Inter-SemiBold.ttf'),
        'Inter-Italic': require('@/assets/fonts/Inter-Italic.ttf'),
        'GeistMono-Regular': require('@/assets/fonts/GeistMono-Regular.ttf'),
    })
    const appearanceLoaded = useAppearanceLoaded()
    const appLockLoaded = useAppLockLoaded()
    const scheme = useColorSchemeName()
    const updateRequired = useUpdateRequired()
    const { ready, session, secondStep, me, refreshMe, signOut } = useAuth()
    const signedIn = Boolean(session)
    const inactiveWorkspace = signedIn && me !== null && !me.workspace.subscribed
    const { route, reload } = useOnboardingRoute()
    const settled = signedIn && me !== null
    const aiConsent = useAiConsent(session?.user.id ?? null)
    const consentKnown = !signedIn || aiConsent.state !== 'loading'
    // The onboarding just ended: the Chief of Staff's page opens once the app has taken over, and it
    // speaks first there. A wide window already opens on that page: a push would stack a second one.
    const [handedOver, setHandedOver] = useState(false)
    const split = useIsSplit()
    const pushTarget = usePushTarget()
    const shortcutTarget = useShortcutTarget()
    const welcome = useWelcomeStage()

    useEffect(() => {
        if (!handedOver || route.kind !== 'app') return
        const timer = setTimeout(() => {
            if (!split) router.push({ pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } })
            setHandedOver(false)
        }, 0)
        return () => clearTimeout(timer)
    }, [handedOver, route.kind, split])

    const onOnboarded = async () => {
        setHandedOver(true)
        await refreshMe().catch(() => {})
        reload()
    }

    useEffect(() => {
        if (fontsLoaded && ready && appearanceLoaded && appLockLoaded && consentKnown) SplashScreen.hideAsync()
    }, [fontsLoaded, ready, appearanceLoaded, appLockLoaded, consentKnown])

    const pathname = usePathname()
    useEffect(() => {
        posthog.screen(pathname)
    }, [pathname])

    if (!fontsLoaded || !ready || !appearanceLoaded || !appLockLoaded || !consentKnown) return null

    const base = scheme === 'dark' ? DarkTheme : DefaultTheme
    const navigationTheme = { ...base, colors: { ...base.colors, primary: brand.base, background: palette[scheme].background, card: palette[scheme].card, text: palette[scheme].foreground, border: palette[scheme].border } }

    // What stands before the app itself, which alone runs calls.
    const gate = updateRequired ? (
        <UpdateRequired />
    ) : secondStep ? (
        <SecondFactor session={secondStep} onSignOut={() => void signOut()} />
    ) : signedIn && aiConsent.state === 'needed' ? (
        <OnboardingShell>
            <AiConsent onAgree={aiConsent.grant} onDecline={() => void signOut()} />
        </OnboardingShell>
    ) : settled && route.kind === 'onboarding' ? (
        <OnboardingShell>
            <Onboarding key={me.workspace.id} state={route.state} onDone={() => void onOnboarded()} onRefused={reload} />
        </OnboardingShell>
    ) : settled && route.kind === 'waitlist' ? (
        <OnboardingShell>
            <WaitlistNotice />
        </OnboardingShell>
    ) : inactiveWorkspace && route.kind === 'loading' ? (
        <OnboardingShell>{null}</OnboardingShell>
    ) : inactiveWorkspace ? (
        <NoPlan />
    ) : null

    return (
        <ThemeProvider value={navigationTheme}>
            {/* iOS picks the bar's ink from the appearance on its own; Android keeps light icons unless told. */}
            <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
            {settled && !updateRequired && aiConsent.state !== 'needed' && <AcceptHeldInvite />}
            <CarSignedOut blocked={!signedIn || gate !== null} />
            <BuddyClock>
                {gate ?? (
                    <CoworkerLooks>
                        <HolidayTheme>
                            <InboxProvider>
                                {signedIn && <OpenPushTarget href={pushTarget.href} onOpened={pushTarget.opened} />}
                                {signedIn && <OpenPushTarget href={shortcutTarget.href} onOpened={shortcutTarget.opened} />}
                                <SplitShell enabled={signedIn}>
                                    <Stack screenOptions={{ headerShown: false }}>
                                        <Stack.Protected guard={signedIn} redirectTo="/sign-in">
                                            {/* Under a conversation, the Home does not draw again until it is back. */}
                                            <Stack.Screen name="(tabs)" options={{ freezeOnBlur: true }} />
                                            <Stack.Screen name="chat/[id]" options={({ route }) => ({ animationTypeForReplace: (route.params as { [RETURNING]?: string } | undefined)?.[RETURNING] ? 'pop' : 'push' })} />
                                            <Stack.Screen name="search" options={{ animation: 'fade' }} />
                                            <Stack.Screen name="coworker/[id]/(tabs)" />
                                            <Stack.Screen name="coworker/[id]/table" options={sheetOptions(scheme, [0.6, 1])} />
                                            <Stack.Screen name="coworker/[id]/email" options={sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="coworker/[id]/apps" options={{ animation: 'none' }} />
                                            <Stack.Screen name="coworker/[id]/catalog" />
                                            <Stack.Screen name="vault/index" />
                                            <Stack.Screen name="connectors/[category]" />
                                            <Stack.Screen name="connectors/connect" options={sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="connectors/entry" options={sheetOptions(scheme, 'fitToContents')} />
                                            {/* Android fits a sheet without letting it scroll, and a single detent closes it at the first pull down. */}
                                            <Stack.Screen name="connectors/health" options={Platform.OS === 'android' ? { ...sheetOptions(scheme, [0.9, 1]), sheetInitialDetentIndex: 'last' } : sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="connectors/drive-folders" options={sheetOptions(scheme, [1])} />
                                            {/* A sheet fitted to its form has nothing to scroll on Android, where the keyboard covers it. */}
                                            <Stack.Screen name="connectors/own" options={sheetOptions(scheme, Platform.OS === 'android' ? [1] : 'fitToContents')} />
                                            <Stack.Screen name="box/[id]/index" />
                                            <Stack.Screen name="box/[id]/share" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="brain/index" />
                                            <Stack.Screen name="brain/page/[slug]" />
                                            <Stack.Screen name="brain/new-page" />
                                            <Stack.Screen name="brain/history/[slug]/index" />
                                            <Stack.Screen name="brain/history/[slug]/[revisionId]" />
                                            <Stack.Screen name="brain/skill-history/[slug]/index" />
                                            <Stack.Screen name="brain/skill-history/[slug]/[revisionId]" />
                                            <Stack.Screen name="brain/proposals" />
                                            <Stack.Screen name="brain/box/[id]" />
                                            <Stack.Screen name="brain/skill/[slug]" />
                                            <Stack.Screen name="brain/new-skill" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="brain/share-skill" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="brain/files" />
                                            <Stack.Screen name="brain/table/[name]" />
                                            <Stack.Screen name="brain/published" />
                                            <Stack.Screen name="coworker/[id]/routine/[kind]/[slug]" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="coworker/[id]/notifications" />
                                            <Stack.Screen name="coworker/[id]/look" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="coworker/[id]/share" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="inbox" options={sheetOptions(scheme, [0.6, 1])} />
                                            <Stack.Screen name="model" options={sheetOptions(scheme, [0.6, 1])} />
                                            <Stack.Screen name="context" options={sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="desktop" options={{ presentation: 'fullScreenModal' }} />
                                            <Stack.Screen name="terminal" options={{ presentation: 'fullScreenModal' }} />
                                            <Stack.Screen name="browser" options={{ presentation: 'fullScreenModal' }} />
                                            <Stack.Screen name="rewind" options={{ presentation: 'fullScreenModal' }} />
                                            <Stack.Screen name="call/[id]" options={{ presentation: 'fullScreenModal', statusBarStyle: 'light' }} />
                                            <Stack.Screen name="settings" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="new-coworker" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="templates" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="new-box" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="providers" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="plan-nudge" options={sheetOptions(scheme, [1])} />
                                            <Stack.Screen name="whats-new" options={sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="referral" options={sheetOptions(scheme, [1])} />
                                            {/* No gesture closes the paywall: only its cross. An iPad shows it as the centred sheet. */}
                                            <Stack.Screen name="paywall" options={split ? { ...sheetOptions(scheme, [1]), sheetGrabberVisible: false, gestureEnabled: false } : { presentation: 'fullScreenModal', gestureEnabled: false }} />
                                            <Stack.Screen name="purchase" options={sheetOptions(scheme, 'fitToContents')} />
                                            <Stack.Screen name="paid-app" options={sheetOptions(scheme, [1])} />
                                        </Stack.Protected>
                                        <Stack.Protected guard={!signedIn} redirectTo="/">
                                            <Stack.Screen name="sign-in" />
                                        </Stack.Protected>
                                    </Stack>
                                </SplitShell>
                                <MediaViewerHost />
                                <SystemDialogHost />
                                {signedIn && <AppLockGate onSignOut={() => void signOut()}>{welcome && <WelcomeBackHost stage={welcome} />}</AppLockGate>}
                                {signedIn && !welcome && <PlanNudgeWatch />}
                                {signedIn && !welcome && <WhatsNewWatch />}
                                {signedIn && <CallHost />}
                                {signedIn && <CarHost />}
                                {PERF_LOG && <FrameMonitor top={4} />}
                                <OpenStartRoute />
                            </InboxProvider>
                        </HolidayTheme>
                    </CoworkerLooks>
                )}
            </BuddyClock>
        </ThemeProvider>
    )
}

export default function RootLayout() {
    return (
        <GestureHandlerRootView style={{ flex: 1 }}>
            {/* Before App, whose first render waits on the fonts: the screens it mounts then already read it. */}
            <ReducedMotionOverride />
            <AuthProvider>
                <I18nProvider>
                    <App />
                </I18nProvider>
            </AuthProvider>
        </GestureHandlerRootView>
    )
}
