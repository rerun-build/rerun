'use client'

import { vaultSignedOutCountAction } from '@/app/api/_actions/vault.actions'
import { useCallback, useState } from 'react'

// Entries of the Vault waiting on a sign-in, as the menu read them itself: null until it first opens,
// when the dashboard layout's count stands in (`useVaultSignedOut`).
export function useVaultSignedOutCount() {
    const [vaultSignedOut, setVaultSignedOut] = useState<number | null>(null)
    const refreshVaultSignedOut = useCallback(() => {
        void vaultSignedOutCountAction().then(setVaultSignedOut)
    }, [])
    return { vaultSignedOut, refreshVaultSignedOut }
}
