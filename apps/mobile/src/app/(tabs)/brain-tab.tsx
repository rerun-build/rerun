import { Redirect } from 'expo-router'

import { useAuth } from '@/auth/AuthProvider'
import { BrainScreen } from '@/components/brain/BrainScreen'
import { InTab } from '@/components/layout/InTab'

// A tab stays mounted: another workspace gets a Brain of its own, not the search or the reading of the one before.
export default function BrainTabRoute() {
    const workspace = useAuth().me?.workspace
    if (workspace?.features?.brain === false) return <Redirect href="/" />
    return (
        <InTab>
            <BrainScreen key={workspace?.id} />
        </InTab>
    )
}
