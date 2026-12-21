import type { PaidAppLinkCode } from '@rerun/contracts'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { TextField } from '@/components/ui/TextField'
import { deviceCountry, e164Number, examplePlaceholder } from '@/lib/phone'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

// The forms and the waiting steps of a paid app's sign-in. The screen holds what was typed only as
// long as it is sent: the password goes to the hub, which hands it to the provider and keeps nothing.

export function LinkedinForm({ busy, onSubmit }: { busy: boolean; onSubmit: (credentials: { email: string; password: string; country: string }) => void }) {
    const t = useTranslations('mobileConnectors.paidApp.linkedin')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const ready = email.includes('@') && password.length > 0
    const submit = () => ready && !busy && onSubmit({ email: email.trim(), password, country: deviceCountry() })
    return (
        <View style={{ gap: spacing.md }}>
            <TextField id="linkedin-email" label={t('email')} value={email} onChangeText={setEmail} verbatim autoFocus disabled={busy} />
            <TextField id="linkedin-password" label={t('password')} value={password} onChangeText={setPassword} secret disabled={busy} onSubmit={submit} />
            <Button label={t('signIn')} size="lg" onPress={submit} loading={busy} disabled={!ready || busy} />
        </View>
    )
}

export function WhatsappForm({ busy, onSubmit }: { busy: boolean; onSubmit: (phoneNumber: string) => void }) {
    const t = useTranslations('mobileConnectors.paidApp.whatsapp')
    const [typed, setTyped] = useState('')
    const country = deviceCountry()
    const number = e164Number(typed, country)
    const submit = () => number && !busy && onSubmit(number)
    return (
        <View style={{ gap: spacing.md }}>
            <TextField id="whatsapp-number" label={t('number')} placeholder={examplePlaceholder(country)} value={typed} onChangeText={setTyped} verbatim autoFocus disabled={busy} onSubmit={submit} />
            <Button label={t('link')} size="lg" onPress={submit} loading={busy} disabled={!number || busy} />
        </View>
    )
}

// The code LinkedIn sent by mail, text or authenticator.
export function PaidAppCodeStep({ sentTo, busy, onSubmit, onResend }: { sentTo: string | null; busy: boolean; onSubmit: (code: string) => void; onResend: () => void }) {
    const t = useTranslations('mobileConnectors.paidApp.code')
    const [code, setCode] = useState('')
    const submit = () => code.trim() && !busy && onSubmit(code.trim())
    return (
        <View style={{ gap: spacing.md }}>
            <TextField id="paid-app-code" label={t('label')} help={sentTo ? t('sentTo', { to: sentTo }) : undefined} value={code} onChangeText={setCode} verbatim autoFocus maxLength={20} disabled={busy} onSubmit={submit} />
            <Button label={t('verify')} size="lg" onPress={submit} loading={busy} disabled={!code.trim() || busy} />
            <Button label={t('resend')} variant="ghost" size="md" onPress={onResend} disabled={busy} />
        </View>
    )
}

// An approval in the LinkedIn app: the screen asks the hub on its own, the button asks at once.
export function ApprovalStep({ busy, onCheck }: { busy: boolean; onCheck: () => void }) {
    const t = useTranslations('mobileConnectors.paidApp.approve')
    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('title')}
            </AppText>
            <Button label={t('check')} size="lg" onPress={onCheck} loading={busy} disabled={busy} />
        </View>
    )
}

// The pairing code to type in WhatsApp › Linked devices › Link with phone number.
export function PairingStep({ link, expired, busy, onNewCode }: { link: PaidAppLinkCode | null; expired: boolean; busy: boolean; onNewCode: () => void }) {
    const t = useTranslations('mobileConnectors.paidApp.pairing')
    const theme = useTheme()
    const [copied, setCopied] = useState(0)
    const code = link?.pairingCode ?? null
    const copy = () => {
        if (!code) return
        void Clipboard.setStringAsync(code)
        setCopied(current => current + 1)
    }
    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('title')}
            </AppText>
            {code && !expired ? (
                <Animated.View key={code} entering={FADE_IN} style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg, borderRadius: radius.lg, backgroundColor: theme.muted }}>
                    <AppText selectable accessibilityLabel={code.split('').join(' ')} style={{ fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36, letterSpacing: 4, fontVariant: ['tabular-nums'] }}>
                        {code}
                    </AppText>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                        <Button label={t('copy')} variant="ghost" size="sm" symbol={copied ? undefined : 'copy'} onPress={copy} />
                        {copied > 0 && <GlassStatus size="xs" animated replayKey={copied} />}
                    </View>
                </Animated.View>
            ) : null}
            <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                {expired ? t('expired') : t('steps')}
            </AppText>
            {expired && <Button label={t('newCode')} size="lg" onPress={onNewCode} loading={busy} disabled={busy} />}
        </View>
    )
}
