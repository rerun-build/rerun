import { describe, expect, it } from 'vitest'
import { memoryDatabase } from '@/ee/test/memory-database'
import { storeOptionMachineColumns, storeOptionTotals, withStoreOptions, type StoreOptionTotals } from './options'

const NOW = new Date('2026-12-20T10:00:00.000Z')
const LATER = '2027-01-20T10:00:00.000Z'
const EARLIER = '2026-12-19T10:00:00.000Z'

const purchase = (product_id: string, kind: string, overrides: Record<string, unknown> = {}) => ({ workspace_id: 7, provider: 'apple', purchase_id: `${product_id}-p`, product_id, kind, environment: 'Sandbox', expires_at: LATER, revoked_at: null, ...overrides })

const NONE: StoreOptionTotals = { linkedinSlots: 0, whatsappSlots: 0, slackSlots: 0, telegramSlots: 0, machine: null, storagePacks: 0 }

describe('storeOptionTotals', () => {
    it('adds up the options still in their period, never refunded', async () => {
        const db = memoryDatabase({
            store_purchases: [
                purchase('rerun.linkedin.2', 'linkedin_slot'),
                purchase('rerun.whatsapp.1', 'whatsapp_slot', { provider: 'google' }),
                purchase('rerun.slack.3', 'slack_slot', { expires_at: EARLIER }),
                purchase('rerun.machine.medium', 'machine'),
                purchase('rerun.machine.large', 'machine', { revoked_at: EARLIER }),
                purchase('rerun.storage.3', 'storage'),
                purchase('rerun.credit.1000', 'credit', { expires_at: null }),
                purchase('rerun.linkedin.1', 'linkedin_slot', { workspace_id: 8 }),
            ],
        })
        expect(await storeOptionTotals(db.client, 7, NOW)).toEqual({ linkedinSlots: 2, whatsappSlots: 1, slackSlots: 0, telegramSlots: 0, machine: 'medium', storagePacks: 3 })
    })

    it('takes the larger of two machines and caps the storage', async () => {
        const db = memoryDatabase({ store_purchases: [purchase('rerun.machine.large', 'machine'), purchase('rerun.machine.medium', 'machine', { provider: 'google' }), purchase('rerun.storage.8', 'storage'), purchase('rerun.storage.5', 'storage', { provider: 'google' })] })
        expect(await storeOptionTotals(db.client, 7, NOW)).toMatchObject({ machine: 'large', storagePacks: 10 })
    })

    it('holds nothing for a workspace that bought nothing', async () => {
        expect(await storeOptionTotals(memoryDatabase({}).client, 7, NOW)).toEqual(NONE)
    })
})

describe('withStoreOptions', () => {
    it('keeps the larger machine and adds the packs to what Stripe bills', () => {
        expect(withStoreOptions({ machine_size: 'small', storage_packs: 1 }, 1, { ...NONE, machine: 'medium', storagePacks: 2 })).toEqual({ machine_size: 'medium', storage_packs: 3 })
        expect(withStoreOptions({ machine_size: 'large', storage_packs: 0 }, 0, { ...NONE, machine: 'medium' })).toEqual({ machine_size: 'large', storage_packs: 0 })
    })

    it('keeps a pack Stripe holds until its renewal', () => {
        expect(withStoreOptions({ machine_size: 'small', storage_packs: 4 }, 1, { ...NONE, storagePacks: 2 })).toEqual({ machine_size: 'small', storage_packs: 4 })
    })

    it('changes nothing without store options', () => {
        expect(withStoreOptions({ machine_size: 'medium', storage_packs: 2 }, 2, NONE)).toEqual({ machine_size: 'medium', storage_packs: 2 })
    })
})

describe('storeOptionMachineColumns', () => {
    it('lands a purchase without taking back what the workspace runs on', () => {
        expect(storeOptionMachineColumns({ machine_size: 'large', storage_packs: 1 }, { machine_size: 'medium', storage_packs: 3 }, { ended: false })).toEqual({ machine_size: 'large', storage_packs: 3 })
    })

    it('recomputes exactly once an option has ended', () => {
        expect(storeOptionMachineColumns({ machine_size: 'large', storage_packs: 3 }, { machine_size: 'small', storage_packs: 0 }, { ended: true })).toEqual({ machine_size: 'small', storage_packs: 0 })
    })
})
