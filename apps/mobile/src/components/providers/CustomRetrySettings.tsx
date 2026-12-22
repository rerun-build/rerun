import { CUSTOM_RETRY, parseRetryField, type AiConnectionView, type UpdateConnectionInput } from '@rerun/contracts'
import { useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Card, SectionTitle, SwitchRow } from '@/components/ui/GroupedList'
import { TextField } from '@/components/ui/TextField'
import { spacing } from '@/theme/tokens'

const shown = (value: number | null | undefined) => (value ? String(value) : '')

// The web's attempts, first wait and later run of a custom endpoint (RER-1514): the two numbers save
// together, the switch at once.
export function CustomRetrySettings({ retry, readOnly, onPatch }: { retry: NonNullable<AiConnectionView['retry']>; readOnly: boolean; onPatch: (patch: UpdateConnectionInput) => Promise<void> }) {
    const t = useTranslations('mobileProviders.retry')
    const [attempts, setAttempts] = useState(shown(retry.attempts))
    const [delay, setDelay] = useState(shown(retry.delaySeconds))
    const [saving, setSaving] = useState(false)
    const nextAttempts = parseRetryField(attempts, CUSTOM_RETRY.attempts)
    const nextDelay = parseRetryField(delay, CUSTOM_RETRY.delaySeconds)
    const valid = nextAttempts !== undefined && nextDelay !== undefined
    const changed = valid && (nextAttempts !== retry.attempts || nextDelay !== retry.delaySeconds)

    const save = async () => {
        if (!valid) return
        setSaving(true)
        try {
            await onPatch({ retryAttempts: nextAttempts, retryDelaySeconds: nextDelay })
        } finally {
            setSaving(false)
        }
    }

    return (
        <View style={{ gap: spacing.sm }}>
            <SectionTitle>{t('title')}</SectionTitle>
            <TextField id="retry-attempts" label={t('attempts')} help={t('attemptsHelp', { min: CUSTOM_RETRY.attempts.min, max: CUSTOM_RETRY.attempts.max })} value={attempts} onChangeText={setAttempts} placeholder={String(CUSTOM_RETRY.attempts.default)} numeric disabled={readOnly || saving} />
            <TextField id="retry-delay" label={t('delay')} help={t('delayHelp', { min: CUSTOM_RETRY.delaySeconds.min, max: CUSTOM_RETRY.delaySeconds.max })} value={delay} onChangeText={setDelay} placeholder={String(CUSTOM_RETRY.delaySeconds.default)} numeric disabled={readOnly || saving} />
            {changed && (
                <View style={{ alignSelf: 'flex-start' }}>
                    <Button label={t('save')} size="sm" loading={saving} onPress={() => void save()} />
                </View>
            )}
            <Card>
                <SwitchRow testID="retry-later" label={t('later')} value={retry.later} disabled={readOnly} onValueChange={later => void onPatch({ retryLater: later })} />
            </Card>
            <AppText variant="footnote" tone="muted">
                {t('laterHelp', { minutes: CUSTOM_RETRY.later.everyMinutes, hours: CUSTOM_RETRY.later.forMinutes / 60 })}
            </AppText>
        </View>
    )
}
