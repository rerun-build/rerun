import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Connector } from '@/components/connectors/connectors-model'
import { ConnectorsScreen } from '@/components/connectors/ConnectorsScreen'
import { openConnector, useAskForApp } from '@/components/connectors/door-actions'
import { useConnectors } from '@/components/connectors/useConnectors'
import { VaultConnected } from '@/components/connectors/VaultConnected'
import { useInTab } from '@/components/layout/InTab'
import { environment } from '@/config/environment'
import { runVaultConnect } from '@/lib/oauth-connect'
import { useReloadOnReturn } from '@/lib/reload-on-return'

// "Vault and connectors", a tab of the Home (a screen of its own on an iPad): the whole workspace's Vault, and the catalog it adds from.
export function VaultScreen() {
    const t = useTranslations('mobileConnectors.sheet')
    const inTab = useInTab()
    const door = useConnectors(null, { health: true })
    const ask = useAskForApp()
    const [reconnecting, setReconnecting] = useState<string | null>(null)
    useReloadOnReturn(door.reload)
    const catalog = useMemo(() => new Map((door.connectors ?? []).map(connector => [connector.slug, connector])), [door.connectors])

    const openEntry = (entry: WorkspaceVaultEntry) => router.push({ pathname: '/connectors/entry', params: { id: entry.id } })
    const connect = (slug: string) => router.push({ pathname: '/connectors/connect', params: { slug } })

    const reconnect = async (entry: WorkspaceVaultEntry) => {
        if (!door.caller || reconnecting) return
        setReconnecting(entry.id)
        try {
            const outcome = await runVaultConnect(door.caller, entry.id)
            if (outcome.status === 'error') Alert.alert(t('failedTitle', { name: entry.name }), outcome.message)
            door.reload()
        } finally {
            setReconnecting(null)
        }
    }

    return (
        <ConnectorsScreen
            coworker={null}
            connectors={door.connectors}
            failed={door.failed}
            rowStateOf={door.rowStateOf}
            busySlug={reconnecting ? (door.vault?.entries.find(entry => entry.id === reconnecting)?.slug ?? null) : null}
            locked={door.vault ? !door.vault.canAdd : false}
            onOpen={(connector: Connector) => openConnector(door, null, connector)}
            onSeeAll={category => router.push({ pathname: '/connectors/[category]', params: { category, locked: door.vault?.canAdd === false ? '1' : '0' } })}
            onRetry={door.reload}
            onAskRerun={ask.askRerun}
            onAskChief={ask.askChief}
            onAddOwn={door.vault?.canAdd ? () => router.push('/connectors/own') : null}
            onBack={inTab ? undefined : () => router.back()}
            connected={browse =>
                door.vault ? (
                    <VaultConnected
                        vault={door.vault}
                        catalog={catalog}
                        health={door.health?.shared ? door.health : null}
                        onHealth={() => router.push('/connectors/health')}
                        reconnecting={reconnecting}
                        onEntry={openEntry}
                        onReconnect={entry => void reconnect(entry)}
                        onConnect={entry => entry.slug && connect(entry.slug)}
                        onWeb={() => void WebBrowser.openBrowserAsync(environment.apiUrl)}
                        onBrowse={browse}
                    />
                ) : null
            }
        />
    )
}
