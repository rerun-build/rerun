import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { setVaultEntryApproval } from '@/api/vault'
import { AppText } from '@/components/ui/AppText'
import { Card } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { Switch } from '@/components/ui/Switch'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// "Ask before posting" of an app that has it (X), its price under the title. The switch moves at once,
// and a refusal of the hub puts it back and says why. The value moved by hand holds only until the
// Vault comes back with another one, saved here or anywhere else.
export function ApprovalSetting({ caller, entry, price, onSaved }: { caller: Caller; entry: WorkspaceVaultEntry; price: string | null; onSaved: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.entry')
    const [moved, setMoved] = useState<{ on: boolean; over: boolean | undefined } | null>(null)
    if (entry.askBeforeWriting === undefined) return null
    const shown = moved && moved.over === entry.askBeforeWriting ? moved.on : entry.askBeforeWriting

    const change = (on: boolean) => {
        const over = entry.askBeforeWriting
        setMoved({ on, over })
        setVaultEntryApproval(caller, entry.id, on).then(onSaved, err => {
            setMoved(null)
            Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
        })
    }

    return (
        <View style={{ gap: spacing.md }}>
            <View style={{ gap: 2 }}>
                <AppText variant="headline">{t('posting')}</AppText>
                {price && (
                    <AppText variant="footnote" tone="muted">
                        {price}
                    </AppText>
                )}
            </View>
            <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                    <Icon name="circle-check" size={19} color={theme.foreground} style={{ opacity: shown ? 1 : 0.35 }} />
                    <AppText variant="body" style={{ flex: 1 }} numberOfLines={1}>
                        {t('askBeforePosting')}
                    </AppText>
                    <Switch value={shown} onValueChange={change} disabled={!entry.canChange} accessibilityLabel={t('askBeforePosting')} />
                </View>
            </Card>
        </View>
    )
}
