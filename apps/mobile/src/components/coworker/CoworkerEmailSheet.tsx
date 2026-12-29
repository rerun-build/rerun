import { COWORKER_MAIL_LEVELS, type CoworkerEmailView, type CoworkerMailLevel } from '@rerun/contracts'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { fetchCoworkerEmail, renewCoworkerEmail, setCoworkerMailLevel } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { AppText } from '@/components/ui/AppText'
import { Card, CardFooter, CheckRow, Rows } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { SheetHeader } from '@/components/ui/SheetHeader'
import * as Haptics from '@/lib/haptics'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const LEVEL_ICON: Record<CoworkerMailLevel, IconName> = { open: 'mail', strict: 'shield-check', off: 'bell-off' }

// What a mail to the coworker's address may do, and a new address that retires the old one. The list of
// senders, the name it signs with and what happens to strangers stay on the web.
export function CoworkerEmailSheet({ agentId }: { agentId: string }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileCoworker.email')
    const tCommon = useTranslations('mobileCommon')
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const [email, setEmail] = useState<CoworkerEmailView | null>(null)
    const [busy, setBusy] = useState(false)
    const failed = (err: unknown) => Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        fetchCoworkerEmail({ accessToken, workspaceId }, agentId).then(setEmail, failed)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per coworker
    }, [accessToken, workspaceId, agentId])

    if (!email?.address || !caller) return null
    const workspaceReceives = email.workspaceReceives !== false
    const locked = busy || email.canManage === false || !workspaceReceives
    const shownLevel = workspaceReceives ? (email.level ?? 'open') : 'off'

    const choose = (level: CoworkerMailLevel) => {
        if (level === email.level) return
        const previous = email
        setEmail({ ...email, level })
        Haptics.selectionAsync()
        setCoworkerMailLevel(caller, agentId, level).then(setEmail, err => {
            setEmail(previous)
            failed(err)
        })
    }

    const renew = () =>
        Alert.alert(t('newAddressConfirm'), undefined, [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            {
                text: t('change'),
                style: 'destructive',
                onPress: () => {
                    setBusy(true)
                    renewCoworkerEmail(caller, agentId)
                        .then(next => {
                            setEmail(next)
                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                        }, failed)
                        .finally(() => setBusy(false))
                },
            },
        ])

    return (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg, gap: spacing.xl }}>
            <SheetHeader title={t('title')} onClose={() => router.back()} />
            <Animated.View key={email.address} entering={FADE_IN} style={{ alignItems: 'center' }}>
                {/* Keyed on the strike: Android does not redraw a line-through set on a text already shown. */}
                <AppText key={shownLevel === 'off' ? 'struck' : 'plain'} testID="coworker-email-address" variant="body" tone="muted" numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: fonts.mono, textDecorationLine: shownLevel === 'off' ? 'line-through' : 'none' }}>
                    {email.address}
                </AppText>
            </Animated.View>
            <View style={{ gap: spacing.md }}>
                <Card>
                    <Rows>
                        {COWORKER_MAIL_LEVELS.map(level => (
                            <CheckRow key={level} testID={`coworker-email-level-${level}`} icon={LEVEL_ICON[level]} label={t(`level.${level}.title`)} detail={t(`level.${level}.description`)} checked={shownLevel === level} disabled={locked} onPress={() => choose(level)} />
                        ))}
                    </Rows>
                </Card>
                {!workspaceReceives && <CardFooter>{t('offForWorkspace')}</CardFooter>}
            </View>
            {email.canManage !== false && (
                <Card>
                    <Pressable testID="coworker-email-new-address" accessibilityRole="button" disabled={busy} onPress={renew} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent', opacity: busy ? 0.45 : 1 })}>
                        <Icon name="refresh-cw" size={19} color={theme.foreground} />
                        <AppText variant="body">{t('newAddress')}</AppText>
                    </Pressable>
                </Card>
            )}
        </ScrollView>
    )
}
