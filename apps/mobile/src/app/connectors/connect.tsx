import { router, useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'

import { useAuth } from '@/auth/AuthProvider'
import { AccessList, useEntryAccess } from '@/components/connectors/AccessList'
import { ConnectSheet } from '@/components/connectors/ConnectSheet'
import { useDoorCoworker } from '@/components/connectors/door-actions'
import { useConnectFlow } from '@/components/connectors/useConnectFlow'
import { useConnectors } from '@/components/connectors/useConnectors'
import { supportAction } from '@/components/home/account-actions'
import { useLegalUrl } from '@/data/useBrand'
import { useVaultAccounts } from '@/data/useVaultAccounts'

// The "Connect" sheet of an app, from the Vault (`agent` absent) or from a coworker's apps.
export default function ConnectSheetScreen() {
    const { slug, agent, name } = useLocalSearchParams<{ slug: string; agent?: string; name?: string }>()
    const agentId = agent ?? null
    const { me } = useAuth()
    const door = useConnectors(agentId)
    const coworker = useDoorCoworker(agentId, name)
    const lending = useVaultAccounts(agentId ?? '', agentId !== null)
    const connector = door.connectors?.find(candidate => candidate.slug === slug) ?? null
    const flow = useConnectFlow({ door, connector, agentId, lending })
    const privacyUrl = useLegalUrl('privacy')
    const entry = flow.itemId ? (door.vault?.entries.find(candidate => candidate.id === flow.itemId) ?? null) : null
    const access = useEntryAccess({ caller: door.caller, itemId: flow.itemId, entry, onSaved: door.reload })

    if (!connector) return null

    return (
        <ConnectSheet
            connector={connector}
            coworker={coworker}
            phase={flow.phase}
            method={flow.method}
            values={flow.values}
            onValue={flow.setValue}
            accounts={agentId ? lending.accountsFor(connector.slug) : []}
            account={flow.account}
            onAccount={flow.setAccount}
            connectedAs={flow.connectedAs ?? entry?.account ?? null}
            failure={flow.failure}
            naming={flow.naming ? { value: flow.naming, saving: flow.savingName, failure: flow.nameFailure, onSave: flow.saveName } : null}
            access={!agentId && door.vault && flow.itemId ? <AccessList vault={door.vault} access={access.access} onChange={access.change} /> : undefined}
            onStart={flow.start}
            onRetry={flow.retry}
            onClose={() => router.back()}
            onPrivacy={privacyUrl ? () => void WebBrowser.openBrowserAsync(privacyUrl) : null}
            onSupport={supportAction(me)}
        />
    )
}
