import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { isCategory, type Connector } from '@/components/connectors/connectors-model'
import { ConnectorList } from '@/components/connectors/ConnectorRow'
import { ConnectorsHeader, headerHeight, PAGE_GUTTER, PAGE_MAX_WIDTH, PageTitle } from '@/components/connectors/ConnectorsScreen'
import { openConnector } from '@/components/connectors/door-actions'
import { useReloadOnReturn } from '@/lib/reload-on-return'
import { useConnectors } from '@/components/connectors/useConnectors'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// "See all" of a category, from either door: every app of it, the same rows as the screen.
export default function ConnectorCategoryScreen() {
    const { category, agent, name, locked: lockedParam } = useLocalSearchParams<{ category: string; agent?: string; name?: string; locked?: string }>()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const tCategory = useTranslations('mobileConnectors.categories')
    const agentId = agent ?? null
    const door = useConnectors(agentId, { health: true })
    useReloadOnReturn(door.reload)
    // Greyed as on the screen it was opened from (a coworker whose Box the member does not manage, a Vault
    // they may not add to), which knows it already.
    const locked = lockedParam === '1'
    if (!isCategory(category)) return <Redirect href="/" />

    const list = (door.connectors ?? []).filter(connector => connector.category === category)
    const open = (connector: Connector) => openConnector(door, agentId, connector, name)

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.xs + headerHeight(null) + spacing.lg, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: PAGE_GUTTER }}>
                <View style={{ width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center', gap: spacing.lg }}>
                    <PageTitle>{tCategory(category)}</PageTitle>
                    <ConnectorList connectors={list} stateOf={door.rowStateOf} disabled={locked} onOpen={open} />
                </View>
            </ScrollView>
            <ConnectorsHeader coworker={null} onBack={() => router.back()} height={headerHeight(null)} />
        </View>
    )
}
