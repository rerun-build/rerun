import type { Client } from '@libsql/client'
import { logger } from '../../lib/logger.js'

// Frozen with the steps that call it (system.db 12, brain.db 4): see `frozen/system-db.ts`.

// Below this share of free pages, VACUUM would rewrite a file of history to give back little: the
// free pages are reused by the next writes instead.
const VACUUM_MIN_FREE_SHARE = 0.25

async function pragmaNumber(client: Client, pragma: string): Promise<number> {
    const rs = await client.execute(`PRAGMA ${pragma}`)
    return Number(rs.rows[0]?.[pragma] ?? 0)
}

// libSQL's vector index keeps a float32 copy of every neighbour in each node, about 300 KB a row,
// and dropping it leaves the file its size until VACUUM rewrites it. VACUUM blocks the engine for
// as long as it rewrites the file and needs about its size free on disk, so it only runs when the
// index was most of the file. When it cannot run, the index is gone all the same and the file opens.
export async function dropVectorIndex(client: Client, index: string): Promise<void> {
    await client.execute(`DROP INDEX IF EXISTS ${index}`)
    const free = await pragmaNumber(client, 'freelist_count')
    const total = await pragmaNumber(client, 'page_count')
    if (total === 0 || free / total < VACUUM_MIN_FREE_SHARE) return
    try {
        await client.execute('VACUUM')
        try {
            await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        } catch {}
    } catch (err) {
        logger.warn({ index, err }, 'vector index dropped, file not compacted')
    }
}
