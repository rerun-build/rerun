import { getSystemDb } from '../db/systemDb.js'

// Senders retry for hours, some for days; a week covers every retry policy we know of.
export const DELIVERY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
export const MAX_DELIVERY_ID_LENGTH = 200

// True when this delivery is new and now taken by this call. Two copies arriving together race on
// the primary key, so exactly one of them wins.
export async function claimDelivery(agentId: string, slug: string, deliveryId: string, now: Date = new Date()): Promise<boolean> {
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: 'DELETE FROM trigger_deliveries WHERE received_at < ?', args: [new Date(now.getTime() - DELIVERY_RETENTION_MS).toISOString()] })
    const inserted = await client.execute({
        sql: 'INSERT OR IGNORE INTO trigger_deliveries (trigger_slug, delivery_id, received_at) VALUES (?, ?, ?)',
        args: [slug, deliveryId.slice(0, MAX_DELIVERY_ID_LENGTH), now.toISOString()],
    })
    return inserted.rowsAffected === 1
}

// A delivery whose run could not start is given back, so the sender's retry gets its run.
export async function releaseDelivery(agentId: string, slug: string, deliveryId: string): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: 'DELETE FROM trigger_deliveries WHERE trigger_slug = ? AND delivery_id = ?', args: [slug, deliveryId.slice(0, MAX_DELIVERY_ID_LENGTH)] })
}
