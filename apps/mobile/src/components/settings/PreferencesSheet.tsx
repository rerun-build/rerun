import { callVoiceFor } from '@rerun/contracts'
import type { Locale } from '@rerun/i18n'
import * as Application from 'expo-application'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Linking, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import { appBuild } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'
import { useCallPrefs } from '@/call/call-prefs'
import { useLegalUrl } from '@/data/useBrand'
import { useReferral } from '@/data/useReferral'
import { useCanLinkComputers, useMentionComputers } from '@/data/useMentionComputers'
import { useHolidaySeason, useHolidayThemeChoice } from '@/components/festive/holiday-theme'
import { askToDeleteAccount, askToLeaveServer, initialsOf, signOutClosingSheet, supportAction } from '@/components/home/account-actions'
import { useGroupMode, type GroupMode } from '@/components/home/useGroupMode'
import { workspaceLabel } from '@/components/home/workspace-logos'
import { useInTab } from '@/components/layout/InTab'
import { AppText } from '@/components/ui/AppText'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { Card, Rows, Separator, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { environment, onCustomServer, webHost } from '@/config/environment'
import { track } from '@/lib/analytics'
import { useAppLockAvailable } from '@/lib/app-lock'
import { useLinkTarget, type LinkTarget } from '@/lib/link-target'
import { microphoneKey, useMicrophoneChoice } from '@/lib/microphone'
import { usePushPermission } from '@/notifications/usePushPermission'
import { useAddOns } from '@/components/settings/addons/useAddOns'
import { useCoworkerDomain } from '@/components/settings/email/useCoworkerDomain'
import { MoodDot } from '@/components/settings/machine/MachineMood'
import { useMachineLine } from '@/components/settings/machine/useMachineLine'
import { useMicrophoneInputs } from '@/components/settings/useMicrophoneInputs'
import { sellsHere } from '@/store/offers'
import { useStoreBilling } from '@/store/useStoreBilling'
import { APPEARANCE_LABELS, useAppearancePreference } from '@/theme/appearance'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const GROUPINGS: { value: GroupMode; label: 'groupRecent' | 'groupByBox' | 'groupConversations' }[] = [
    { value: 'recent', label: 'groupRecent' },
    { value: 'box', label: 'groupByBox' },
    { value: 'conversations', label: 'groupConversations' },
]

const LINK_TARGETS: { value: LinkTarget; label: 'linksBrowser' | 'linksRerun' }[] = [
    { value: 'browser', label: 'linksBrowser' },
    { value: 'app', label: 'linksRerun' },
]

// Each language in its own words, whatever the current one: Hermes has no Intl.DisplayNames.
const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français', es: 'Español', pt: 'Português', de: 'Deutsch', tr: 'Türkçe', ar: 'العربية', zh: '简体中文', 'zh-TW': '繁體中文 (台灣)', he: 'עברית', ko: '한국어', ro: 'Română', uk: 'Українська', nl: 'Nederlands', vi: 'Tiếng Việt', ja: '日本語', it: 'Italiano', ru: 'Русский', bg: 'Български' }

// The phone's own routing (AirPods, a headset, the built-in microphone) until another one is picked.
const SYSTEM_MICROPHONE = 'system'

const AVATAR_SIZE = 44

const isPhoneAlias = (email: string) => email.endsWith('@phone.rerun.build')

export function PreferencesSheet() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { me, session, signOut: signOutNow } = useAuth()
    // A tab of the Home has no sheet to close first.
    const inTab = useInTab()
    const signOut = inTab ? signOutNow : signOutClosingSheet(signOutNow)
    const { value: referral } = useReferral()
    const [appearance] = useAppearancePreference()
    const appLock = useAppLockAvailable()
    const [group, chooseGroup] = useGroupMode()
    const [linkTarget, chooseLinkTarget] = useLinkTarget()
    const holidaySeason = useHolidaySeason()
    const [holidayTheme, chooseHolidayTheme] = useHolidayThemeChoice()
    const push = usePushPermission()
    const computers = useMentionComputers()
    const canLinkComputers = useCanLinkComputers()
    const coworkerDomain = useCoworkerDomain()
    const t = useTranslations('mobileSettings.preferences')
    const tHome = useTranslations('mobileHome')
    const tVoice = useTranslations('mobileSettings.voice')
    const tBilling = useTranslations('mobileBilling.subscription')
    // Billing is an admin's: the row shows where the store sells and the caller may buy.
    const subscription = sellsHere(useStoreBilling().billing)
    const machine = useMachineLine()
    const tMachine = useTranslations('mobileSettings.machine')
    const { addOns } = useAddOns({ vault: false })
    const tAddOns = useTranslations('mobileSettings.addOns')
    const locale = useLocale()
    const callVoice = callVoiceFor(locale, useCallPrefs().voices[locale])
    const microphones = useMicrophoneInputs()
    const [microphone, chooseMicrophone] = useMicrophoneChoice()

    const user = me?.user
    // An organization's own pages under its brand, and none of Rerun's.
    const privacyUrl = useLegalUrl('privacy')
    const termsUrl = useLegalUrl('terms')
    const contactSupport = supportAction(me)
    const supportRows = [
        ...(contactSupport ? [{ label: t('contactSupport'), icon: 'life-buoy' as const, external: false, onPress: contactSupport }] : []),
        ...(privacyUrl ? [{ label: t('privacy'), icon: 'shield-check' as const, external: true, onPress: () => void WebBrowser.openBrowserAsync(privacyUrl) }] : []),
        ...(termsUrl ? [{ label: t('terms'), icon: 'file-text' as const, external: true, onPress: () => void WebBrowser.openBrowserAsync(termsUrl) }] : []),
    ]
    const email = user?.email && !isPhoneAlias(user.email) ? user.email : null
    const version = `${Application.nativeApplicationVersion ?? '0.0.0'} (${appBuild})`

    const openAiProviders = () => {
        track('connection_cta_clicked', { source: 'ios_settings' })
        router.push('/providers')
    }

    // A form sheet lays out its scroll view itself: wrapped in a view, it is laid out at no height.
    const list = (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: inTab ? insets.top + spacing.sm : spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
            <SheetHeader title={t('title')} onClose={inTab ? undefined : () => router.back()} />

            <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg }}>
                    <View style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                        <AppText variant="headline" maxFontSizeMultiplier={1}>
                            {initialsOf(user) ?? '?'}
                        </AppText>
                    </View>
                    <View style={{ flex: 1 }}>
                        <AppText variant="headline" numberOfLines={1} style={{ fontSize: 17 }}>
                            {user?.name?.trim() || email || t('yourAccount')}
                        </AppText>
                        {email && user?.name?.trim() ? (
                            <AppText variant="footnote" tone="muted" numberOfLines={1}>
                                {email}
                            </AppText>
                        ) : null}
                    </View>
                </View>
                <Separator />
                <SettingsRow icon="building" label={t('workspace')} value={workspaceLabel(me?.workspace)} />
                <Separator />
                {subscription && (
                    <>
                        <SettingsRow testID="row-subscription" icon="credit-card" label={tBilling('title')} accessory="chevron" onPress={() => router.push('/settings/subscription')} />
                        <Separator />
                    </>
                )}
                {machine && (
                    <>
                        <SettingsRow testID="row-machine" icon="server" label={tMachine('title')} valueIcon={<MoodDot mood={machine.mood} />} value={tMachine(`state.${machine.mood}`)} accessory="chevron" onPress={() => router.push('/settings/machine')} />
                        <Separator />
                    </>
                )}
                {addOns && addOns.length > 0 && (
                    <>
                        <SettingsRow testID="row-add-ons" icon="puzzle" label={tAddOns('title')} accessory="chevron" onPress={() => router.push('/settings/add-ons')} />
                        <Separator />
                    </>
                )}
                <SettingsRow icon="cpu" label={t('aiProviders')} accessory="chevron" onPress={openAiProviders} />
                {referral && (
                    <>
                        <Separator />
                        <SettingsRow testID="row-referral" icon="gift" label={tHome('rail.inviteFriends')} accessory="chevron" onPress={() => router.push('/referral')} />
                    </>
                )}
            </Card>

            <Card>
                <Rows>
                    {[
                        <SettingsRow key="appearance" testID="row-appearance" icon="paintbrush" label={t('appearance')} value={t(APPEARANCE_LABELS[appearance])} accessory="chevron" onPress={() => router.push('/settings/appearance')} />,
                        <SettingsRow key="language" testID="row-language" icon="languages" label={t('language')} value={LANGUAGE_NAMES[locale]} accessory="external" onPress={() => Linking.openSettings()} />,
                        <SettingsRow key="links" testID="row-links" icon="globe" label={t('openLinks')} menu={{ options: LINK_TARGETS.map(option => ({ value: option.value, label: t(option.label) })), selected: linkTarget, onPick: value => chooseLinkTarget(value as LinkTarget) }} />,
                        <SettingsRow key="group" testID="row-group" icon="users" label={t('coworkerList')} menu={{ options: GROUPINGS.map(option => ({ value: option.value, label: t(option.label) })), selected: group, onPick: value => chooseGroup(value as GroupMode) }} />,
                        <SettingsRow key="voice" testID="row-voice" icon="phone" label={t('voice')} value={callVoice?.name ?? tVoice('phone')} accessory="chevron" onPress={() => router.push('/settings/voice')} />,
                        microphones.length > 1 && (
                            <SettingsRow
                                key="microphone"
                                testID="row-microphone"
                                icon="mic"
                                label={t('microphone')}
                                menu={{
                                    options: [{ value: SYSTEM_MICROPHONE, label: t('microphoneSystem') }, ...microphones.map(input => ({ value: microphoneKey(input), label: input.name }))],
                                    selected: microphone && microphones.some(input => microphoneKey(input) === microphone) ? microphone : SYSTEM_MICROPHONE,
                                    onPick: value => chooseMicrophone(value === SYSTEM_MICROPHONE ? null : value),
                                }}
                            />
                        ),
                        holidaySeason && <SwitchRow key="holiday" testID="row-holiday-theme" icon="gift" label={t('holidayTheme')} value={holidayTheme} onValueChange={chooseHolidayTheme} />,
                    ]}
                </Rows>
            </Card>

            <Card>
                <Rows>
                    {[
                        <SettingsRow key="notifications" testID="row-notifications" icon="bell" label={t('notifications')} value={push.status !== null && (push.status !== 'granted' || push.on === false) ? t('pushOff') : undefined} accessory="chevron" onPress={() => router.push('/settings/notifications')} />,
                        appLock && <SettingsRow key="lock" testID="row-app-lock" icon="scan-face" label={t('appLock')} accessory="chevron" onPress={() => router.push('/settings/lock')} />,
                        <SettingsRow key="storage" testID="row-storage" icon="database" label={t('storage')} accessory="chevron" onPress={() => router.push('/settings/storage')} />,
                        coworkerDomain && <SettingsRow key="email" testID="row-email" icon="mail" label={t('email')} value={coworkerDomain.domain?.status === 'verified' ? coworkerDomain.domain.domain : coworkerDomain.sharedDomain} accessory="chevron" onPress={() => router.push('/settings/email')} />,
                        ((computers && computers.length > 0) || canLinkComputers) && <SettingsRow key="computers" testID="row-computers" icon="monitor" label={t('computers')} accessory="chevron" onPress={() => router.push('/settings/computers')} />,
                    ]}
                </Rows>
            </Card>

            {supportRows.length > 0 && (
                <Card>
                    <Rows>
                        {supportRows.map(row => (
                            <SettingsRow key={row.label} icon={row.icon} label={row.label} accessory={row.external ? 'external' : undefined} onPress={row.onPress} />
                        ))}
                    </Rows>
                </Card>
            )}

            <Card>
                <SettingsRow icon="info" label={t('version')} value={version} />
                {onCustomServer ? (
                    <>
                        <Separator />
                        <SettingsRow testID="row-server" icon="server" label={t('server')} value={webHost} onPress={() => askToLeaveServer(signOut)} />
                    </>
                ) : (
                    environment.name !== 'production' && (
                        <>
                            <Separator />
                            <SettingsRow icon="server" label={t('environment')} value={environment.name} />
                        </>
                    )
                )}
            </Card>

            <Card>
                <SettingsRow icon="log-out" label={t('signOut')} onPress={signOut} />
            </Card>

            <Pressable onPress={() => session && askToDeleteAccount(session.access_token, signOut)} accessibilityRole="button" hitSlop={spacing.md} style={({ pressed }) => ({ alignSelf: 'center', opacity: pressed ? 0.5 : 1 })}>
                <AppText variant="footnote" tone="destructive">
                    {t('deleteAccount')}
                </AppText>
            </Pressable>
        </ScrollView>
    )
    if (!inTab) return list
    // A tab runs under the status bar: its rows fade out before they reach it.
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            {list}
            <EdgeFade edge="top" height={insets.top + spacing.lg} solid={insets.top} />
        </View>
    )
}
