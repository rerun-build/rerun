import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { replaceVaultValues } from '@/api/vault'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Card } from '@/components/ui/GroupedList'
import { TextField } from '@/components/ui/TextField'
import { FADE_IN } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

// A secret's new values, one masked field per variable (RER-1640): a field left empty keeps its value,
// and the secret keeps its name and the coworkers it is lent to.
export function SecretValueSetting({ caller, entry, onSaved }: { caller: Caller; entry: WorkspaceVaultEntry; onSaved: () => void }) {
    const t = useTranslations('mobileConnectors.entry')
    const [values, setValues] = useState<Record<string, string>>({})
    const [busy, setBusy] = useState(false)
    const [replaced, setReplaced] = useState(0)
    if (entry.kind !== 'secret' || !entry.variables?.length) return null
    const typed = Object.fromEntries(Object.entries(values).filter(([, value]) => value))
    const ready = Object.keys(typed).length > 0 && entry.canChange && !busy

    const type = (key: string, value: string) => {
        setReplaced(0)
        setValues(current => ({ ...current, [key]: value }))
    }
    const replace = () => {
        setBusy(true)
        replaceVaultValues(caller, entry.id, typed)
            .then(
                () => {
                    setValues({})
                    setReplaced(count => count + 1)
                    onSaved()
                },
                err => Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
            )
            .finally(() => setBusy(false))
    }

    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="headline">{t('value')}</AppText>
            <Card>
                <View style={{ gap: spacing.md, padding: spacing.lg }}>
                    {entry.variables.map(key => (
                        <TextField key={key} id={`secret-value-${key}`} label={key} value={values[key] ?? ''} onChangeText={value => type(key, value)} secret maxLength={10_000} disabled={busy || !entry.canChange} />
                    ))}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm }}>
                        {replaced > 0 && (
                            <Animated.View entering={FADE_IN} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <GlassStatus size="xs" animated replayKey={replaced} />
                                <AppText variant="footnote" tone="muted">
                                    {t('replaced')}
                                </AppText>
                            </Animated.View>
                        )}
                        <Button label={t('replace')} onPress={replace} size="sm" loading={busy} disabled={!ready} />
                    </View>
                </View>
            </Card>
        </View>
    )
}
