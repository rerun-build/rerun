import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Connector, RowState } from '@/components/connectors/connectors-model'
import { ConnectorList } from '@/components/connectors/ConnectorRow'
import { openConnector } from '@/components/connectors/door-actions'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { Skeleton } from '@/components/ui/Skeleton'
import { spacing } from '@/theme/tokens'

import { useAddOns, useAddOnAccounts } from './useAddOns'

// The workspace's add-ons, as in the workspace menu of the web: a paid app shows the accounts signed out,
// how many it runs, or what it does while it runs none; X, paid per post, keeps its line. Each opens its own screen.
export function AddOnsScreen() {
    const t = useTranslations('mobileSettings.addOns')
    const { door, addOns } = useAddOns()
    const accounts = useAddOnAccounts(door, addOns)

    const stateOf = (connector: Connector): RowState => {
        const held = connector.paidApp ? accounts[connector.paidApp] : undefined
        if (held && held.signedOut > 0) return { action: 'open', detail: { text: t('signedOut', { count: held.signedOut }), tone: 'destructive' } }
        const text = held && held.running > 0 ? t('connected', { count: held.running }) : t(`hint.${connector.paidApp ?? 'x'}`)
        return { action: 'open', detail: { text, tone: 'muted' } }
    }

    return (
        <SettingsSheet title={t('title')}>
            {addOns === null ? (
                <View style={{ gap: spacing.lg }}>
                    <Skeleton style={{ height: 256, borderRadius: 18 }} />
                </View>
            ) : (
                <ConnectorList connectors={addOns} stateOf={stateOf} onOpen={connector => openConnector(door, null, connector)} />
            )}
        </SettingsSheet>
    )
}
