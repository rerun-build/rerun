// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { answerBootParts } from '@/test/boot-fetch'

// Next runs the server actions of a tab one after the other: the Vault, read with three of them, took as
// long as the three together, behind those of the menu it was opened from (RER-1888).

const actions = vi.hoisted(() => ({ listVaultAction: vi.fn(() => new Promise(() => {})), vaultPaidAccountsAction: vi.fn(() => new Promise(() => {})), vaultCatalogAction: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/app/api/_actions/vault.actions', () => actions)
vi.unmock('@/lib/boot/read-boot-part')

const { useVault } = await import('./useVault')

const LISTING = { entries: [], coworkers: [], canAdd: true, isAdmin: true, canRename: true }
const APP = { slug: 'gmail', name: 'Gmail' }

let vault: ReturnType<typeof useVault>
// The panel, mounted with the dialog, is what asks for the catalog.
function Panel({ loadCatalog }: { loadCatalog: () => Promise<unknown> }) {
    useEffect(() => void loadCatalog().catch(() => {}), [loadCatalog])
    return null
}
function Vault({ open }: { open: boolean }) {
    const shown = useVault(open)
    useEffect(() => void (vault = shown))
    return open ? createElement(Panel, { loadCatalog: shown.loadCatalog }) : null
}

let root: Root
const show = async (open: boolean) => {
    await act(async () => root.render(createElement(Vault, { open })))
    await act(async () => void (await new Promise(resolve => setTimeout(resolve, 60))))
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    root = createRoot(document.createElement('div'))
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
})

describe('the Vault as it opens', () => {
    it('reads its entries, its paid accounts and the catalog in one GET, without a server action', async () => {
        const asked = answerBootParts(key => ({ ok: true, result: { vaultListing: LISTING, vaultPaidAccounts: [], vaultCatalog: [APP] }[key] }))
        await show(true)

        expect(asked.map(parts => parts.toSorted())).toEqual([['vaultCatalog', 'vaultListing', 'vaultPaidAccounts']])
        for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled()
        expect(vault.listing).toEqual(LISTING)
        expect(vault.catalog).toEqual([APP])
    })

    it('opens again on what it last read, and reads it anew', async () => {
        const answers = { vaultListing: LISTING, vaultPaidAccounts: [], vaultCatalog: [APP] }
        answerBootParts(key => ({ ok: true, result: answers[key as keyof typeof answers] }))
        await show(true)
        await show(false)

        const late = new Promise(() => {})
        const asked = answerBootParts(() => late)
        await show(true)
        expect(asked).toHaveLength(1)
        expect(vault.listing).toEqual(LISTING)
        expect(vault.catalog).toEqual([APP])
    })

    it('says it could not be read when the hub does not answer', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
        await show(true)
        expect(vault.listing).toBeNull()
        expect(vault.error).toBeTruthy()
    })
})
