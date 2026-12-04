import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-trigger-deliveries-'))

const { describe, expect, it } = await import('vitest')
const { claimDelivery, DELIVERY_RETENTION_MS, releaseDelivery } = await import('./deliveries.js')

const agentId = 'deliveries'

describe('trigger deliveries', () => {
    it('takes a delivery once, per trigger', async () => {
        expect(await claimDelivery(agentId, 'subscribr', 'del_1')).toBe(true)
        expect(await claimDelivery(agentId, 'subscribr', 'del_1')).toBe(false)
        expect(await claimDelivery(agentId, 'other', 'del_1')).toBe(true)
    })

    it('lets exactly one of two copies arriving together through', async () => {
        const results = await Promise.all([claimDelivery(agentId, 'race', 'del_9'), claimDelivery(agentId, 'race', 'del_9')])
        expect(results.filter(Boolean)).toHaveLength(1)
    })

    it('gives a released delivery back to the next retry', async () => {
        expect(await claimDelivery(agentId, 'retry', 'del_2')).toBe(true)
        await releaseDelivery(agentId, 'retry', 'del_2')
        expect(await claimDelivery(agentId, 'retry', 'del_2')).toBe(true)
    })

    it('forgets a delivery after the retention', async () => {
        const then = new Date('2026-12-01T00:00:00.000Z')
        expect(await claimDelivery(agentId, 'old', 'del_3', then)).toBe(true)
        expect(await claimDelivery(agentId, 'old', 'del_3', new Date(then.getTime() + DELIVERY_RETENTION_MS - 1000))).toBe(false)
        expect(await claimDelivery(agentId, 'old', 'del_3', new Date(then.getTime() + DELIVERY_RETENTION_MS + 1000))).toBe(true)
    })
})
