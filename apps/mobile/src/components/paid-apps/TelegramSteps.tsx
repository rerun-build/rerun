import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { spacing } from '@/theme/tokens'

const BOTFATHER = 'https://t.me/BotFather'

const openInTelegram = (url: string) => void Linking.openURL(url).catch(() => undefined)

// The coworker's bot, made once in @BotFather: its token pasted here gives it to the coworker.
export function TelegramTokenStep({ coworker, busy, onSubmit }: { coworker: string; busy: boolean; onSubmit: (token: string) => void }) {
    const t = useTranslations('mobileConnectors.paidApp.telegram')
    const [token, setToken] = useState('')
    const steps = [t('stepOpen'), t('stepCreate', { name: coworker }), t('stepPaste')]
    return (
        <View style={{ gap: spacing.md }}>
            <View style={{ gap: spacing.xs }}>
                {steps.map((text, index) => (
                    <AppText key={text} variant="callout" tone="muted">
                        {t('step', { number: index + 1, text })}
                    </AppText>
                ))}
            </View>
            <Button label={t('openBotFather')} variant="outline" size="lg" symbol="arrow-up-right" onPress={() => openInTelegram(BOTFATHER)} disabled={busy} />
            <TextField id="telegram-token" label={t('token')} value={token} onChangeText={setToken} verbatim disabled={busy} />
            <Button label={t('connect')} size="lg" onPress={() => onSubmit(token.trim())} loading={busy} disabled={!token.trim() || busy} />
        </View>
    )
}

export function TelegramOpenButton({ link }: { link: string }) {
    const t = useTranslations('mobileConnectors.paidApp.telegram')
    return <Button label={t('open')} variant="outline" size="lg" symbol="arrow-up-right" onPress={() => openInTelegram(link)} />
}
