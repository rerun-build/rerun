import { router, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { type Connector } from '@/components/connectors/connectors-model'
import { ConnectorList } from '@/components/connectors/ConnectorRow'
import { ConnectorsScreen, SectionHeading } from '@/components/connectors/ConnectorsScreen'
import { EmptyConnected } from '@/components/connectors/EmptyConnected'
import { openConnector, useAskForApp, useDoorCoworker } from '@/components/connectors/door-actions'
import { useReloadOnReturn } from '@/lib/reload-on-return'
import { useConnectors } from '@/components/connectors/useConnectors'
import { useCoworkerManageLock } from '@/data/useCoworkerAccess'

// A coworker's door of "Vault and connectors": the app goes to this coworker, its face in the header.
export default function CoworkerConnectorsScreen() {
    const { id: agentId, name = '' } = useLocalSearchParams<{ id: string; name?: string }>()
    const t = useTranslations('mobileConnectors')
    const door = useConnectors(agentId)
    const coworker = useDoorCoworker(agentId, name)
    const lock = useCoworkerManageLock(agentId, 'apps.connect')
    const ask = useAskForApp()
    useReloadOnReturn(door.reload)

    const openApps = () => router.dismissTo({ pathname: '/coworker/[id]', params: { id: agentId, name: coworker?.name ?? name } })
    const open = (connector: Connector) => openConnector(door, agentId, connector, coworker?.name ?? name)
    const held = (door.connectors ?? []).filter(connector => connector.installStatus === 'active' || connector.installStatus === 'needs_auth')

    return (
        <ConnectorsScreen
            coworker={coworker}
            connectors={door.connectors}
            failed={door.failed}
            rowStateOf={door.rowStateOf}
            locked={lock.locked}
            onOpen={open}
            onSeeAll={category => router.push({ pathname: '/connectors/[category]', params: { category, agent: agentId, name: coworker?.name ?? name, locked: lock.locked ? '1' : '0' } })}
            onRetry={door.reload}
            onAskRerun={ask.askRerun}
            onAskChief={ask.askChief}
            onBack={() => router.back()}
            connected={browse =>
                held.length === 0 ? (
                    <EmptyConnected title={t('connected.emptyCoworker', { name: coworker?.name ?? name })} body={t('connected.emptyCoworkerBody')} onBrowse={browse} />
                ) : (
                    <View>
                        <SectionHeading title={t('connected.coworkerApps')} />
                        <ConnectorList connectors={held} stateOf={connector => (connector.installStatus === 'active' ? { action: 'open', detail: null } : door.rowStateOf(connector))} onOpen={connector => (connector.installStatus === 'active' ? openApps() : open(connector))} />
                    </View>
                )
            }
        />
    )
}
