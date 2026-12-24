import { Redirect } from 'expo-router'

import { useAuth } from '@/auth/AuthProvider'
import { VaultScreen } from '@/components/connectors/VaultScreen'
import { InTab } from '@/components/layout/InTab'

// A tab stays mounted: another workspace gets a Vault of its own, not the search of the one before.
export default function VaultTabRoute() {
    const workspace = useAuth().me?.workspace
    if (workspace?.features?.vault === false) return <Redirect href="/" />
    return (
        <InTab>
            <VaultScreen key={workspace?.id} />
        </InTab>
    )
}
