'use client'

import { useCallback, useEffect, useState } from 'react'
import type { VaultListing } from '@rerun/contracts'

import type { VaultCatalogApp, VaultPaidAccount } from '@/lib/vault/types'
import { RefusalError } from '@/hooks/useErrorText'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { usePaidAppsStore } from '@/stores/paid-apps.store'

async function readVaultCatalog(): Promise<VaultCatalogApp[]> {
    const res = await readBootPart('vaultCatalog')
    if (!res.ok) throw new RefusalError(res)
    return res.result
}

// The workspace's Vault while its dialog is open: read when it opens, read again after every change,
// since an attachment refused by the engine or a sign-in that just landed is only known there. The dialog
// stays mounted once closed: it opens again on what it last read, catalog included, and reads it anew.
export function useVault(open: boolean) {
    const [listing, setListing] = useState<VaultListing | null>(null)
    const [paid, setPaid] = useState<VaultPaidAccount[]>([])
    const [catalog, setCatalog] = useState<VaultCatalogApp[] | null>(null)
    const [error, setError] = useState<unknown>(null)

    const reload = useCallback(async () => {
        setError(null)
        try {
            const [res, accounts] = await Promise.all([readBootPart('vaultListing'), readBootPart('vaultPaidAccounts')])
            if (res.ok) setListing(res.result)
            else setError(new RefusalError(res))
            if (accounts.ok) setPaid(accounts.result)
        } catch (err) {
            setError(err)
        }
    }, [])

    const loadCatalog = useCallback(async () => {
        const apps = await readVaultCatalog()
        setCatalog(apps)
        return apps
    }, [])

    // Bumped when an account connects from elsewhere (a paid app's window, a sign-in link finished once its
    // entry was left): the Vault lists it without being reopened.
    const paidAppsRevision = usePaidAppsStore(s => s.revision)

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (open) void reload()
    }, [open, reload, paidAppsRevision])

    return { listing, paid, catalog, error, reload, loadCatalog }
}
