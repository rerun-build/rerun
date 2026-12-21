import { router } from 'expo-router'
import { useState } from 'react'

import { AccessList, useEntryAccess } from '@/components/connectors/AccessList'
import { OwnConnectorSheet } from '@/components/connectors/OwnConnectorSheet'
import { useConnectors } from '@/components/connectors/useConnectors'

// A server or a key the catalog does not have, added to the workspace's Vault.
export default function OwnConnectorScreen() {
    const door = useConnectors(null)
    const [itemId, setItemId] = useState<string | null>(null)
    const entry = itemId ? (door.vault?.entries.find(candidate => candidate.id === itemId) ?? null) : null
    const access = useEntryAccess({ caller: door.caller, itemId, entry, onSaved: door.reload })
    return (
        <OwnConnectorSheet
            caller={door.caller}
            access={door.vault ? <AccessList vault={door.vault} access={access.access} onChange={access.change} /> : null}
            onAdded={added => {
                setItemId(added)
                door.reload()
            }}
            onClose={() => router.back()}
        />
    )
}
