import { describe, expect, it } from 'vitest'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { activeStoreOptions, storeSlotsOf, storeSlotsOfAddon } from './slots-store'

const NOW = new Date('2026-12-20T10:00:00.000Z')
const LATER = '2027-01-20T10:00:00.000Z'

const option = (product_id: string, kind: string, overrides: Record<string, unknown> = {}) => ({ workspace_id: 7, provider: 'apple', purchase_id: product_id, product_id, kind, expires_at: LATER, revoked_at: null, ...overrides })

describe('the accounts bought in the store', () => {
    it('count the level of each option still running', async () => {
        const db = fakeSupabase(tableResolver({
            store_purchases: [
                option('rerun.linkedin.2', 'linkedin_slot'),
                option('rerun.linkedin.1', 'linkedin_slot', { provider: 'google' }),
                option('rerun.whatsapp.3', 'whatsapp_slot', { expires_at: '2026-12-19T10:00:00.000Z' }),
                option('rerun.slack.1', 'slack_slot', { revoked_at: '2026-12-19T10:00:00.000Z' }),
                option('rerun.credit.1000', 'credit', { expires_at: null }),
            ],
        }))
        const products = await activeStoreOptions(db.client, 7, NOW)
        expect(storeSlotsOf(products)).toEqual({ linkedin_slot: 3, whatsapp_slot: 0, slack_slot: 0, telegram_slot: 0 })
        expect(storeSlotsOfAddon(products, 'linkedin_slot')).toBe(3)
        expect(storeSlotsOfAddon(products, 'storage_pack')).toBe(0)
    })

    it('leave out a product this hub does not sell', async () => {
        const db = fakeSupabase(tableResolver({ store_purchases: [option('rerun.linkedin.9', 'linkedin_slot')] }))
        expect(await activeStoreOptions(db.client, 7, NOW)).toEqual([])
    })
})
