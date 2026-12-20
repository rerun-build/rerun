import { describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_actions/vault.actions', () => ({ vaultPaidAccountsAction: vi.fn() }))

import { countAccounts } from './paid-apps.store'

const account = (slug: 'linkedin' | 'whatsapp', status: 'connected' | 'paused' | 'needs_reconnect' | 'connecting', connectionId: string) => ({ slug, status, connectionId })

describe('countAccounts', () => {
    it('counts the accounts holding a slot, paused ones included, and keeps the first one signed out to reconnect', () => {
        const counts = countAccounts([account('linkedin', 'connected', 'a'), account('linkedin', 'paused', 'b'), account('linkedin', 'needs_reconnect', 'c'), account('linkedin', 'needs_reconnect', 'd'), account('whatsapp', 'connecting', 'e')])
        expect(counts.linkedin).toEqual({ running: 2, signedOut: { count: 2, firstId: 'c' } })
        expect(counts.whatsapp).toEqual({ running: 0, signedOut: null })
        expect(counts.slack).toBeUndefined()
    })
})
