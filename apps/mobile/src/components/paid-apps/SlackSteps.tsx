import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/TextField'
import { spacing } from '@/theme/tokens'

const SLACK_APPS_PAGE = 'https://api.slack.com/apps'

// The customer's Slack, set up once: the configuration token an admin generates on api.slack.com/apps,
// pasted as Slack shows it.
export function SlackTokenStep({ busy, onSubmit }: { busy: boolean; onSubmit: (pasted: string) => void }) {
    const t = useTranslations('mobileConnectors.paidApp.slack')
    const [pasted, setPasted] = useState('')
    return (
        <View style={{ gap: spacing.md }}>
            <TextField id="slack-token" label={t('token')} help={t('tokenHelp')} value={pasted} onChangeText={setPasted} verbatim multiline disabled={busy} />
            <Button label={t('save')} size="lg" onPress={() => onSubmit(pasted.trim())} loading={busy} disabled={!pasted.trim() || busy} />
            <Button label={t('openSlack')} variant="ghost" size="md" symbol="arrow-up-right" onPress={() => void WebBrowser.openBrowserAsync(SLACK_APPS_PAGE)} disabled={busy} />
        </View>
    )
}

// Slack's own page allows the coworker in; the screen reads the accounts again until it shows up.
export function SlackAllowStep({ authorizeUrl }: { authorizeUrl: string }) {
    const t = useTranslations('mobileConnectors.paidApp.slack')
    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('waiting')}
            </AppText>
            <Button label={t('allow')} size="lg" symbol="arrow-up-right" onPress={() => void WebBrowser.openBrowserAsync(authorizeUrl)} />
        </View>
    )
}
