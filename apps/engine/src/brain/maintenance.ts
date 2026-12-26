import { getBrainDb } from '../db/brainDb.js'
import { logger } from '../lib/logger.js'
import { embedPendingChunks } from './embedding.js'
import { accessJson, indexPage, listPageFiles, unindexPage } from './pages.js'

const MAINTENANCE_INTERVAL_MS = 10 * 60 * 1000

let lastRunAt = 0

// The files are the source of truth and the shell can reach them, so a page edited or removed by
// hand (or restored from an archive) is folded back into the index here.
export async function syncBrainIndex(): Promise<{ reindexed: number; removed: number }> {
    const client = await getBrainDb()
    const [files, rs, unchunked] = await Promise.all([
        listPageFiles(),
        client.execute('SELECT slug, hash, access_json FROM brain_pages'),
        client.execute('SELECT slug FROM brain_pages WHERE slug NOT IN (SELECT slug FROM brain_chunks)'),
    ])
    const indexed = new Map(rs.rows.map(r => [String(r.slug), String(r.hash)]))
    // Who reads a page moves neither its hash, so an access changed by hand is caught on its own.
    const accessOf = new Map(rs.rows.map(r => [String(r.slug), r.access_json == null ? null : String(r.access_json)]))
    // An empty page indexed before it got a chunk of its own keeps its hash, so only this finds it.
    const withoutChunks = new Set(unchunked.rows.map(r => String(r.slug)))
    let reindexed = 0
    for (const file of files) {
        if (indexed.get(file.slug) !== file.hash || withoutChunks.has(file.slug) || accessOf.get(file.slug) !== accessJson(file.access)) {
            await indexPage(file)
            reindexed++
        }
        indexed.delete(file.slug)
    }
    for (const slug of indexed.keys()) await unindexPage(slug)
    return { reindexed, removed: indexed.size }
}

export async function maintainBrain(): Promise<void> {
    const synced = await syncBrainIndex()
    if (synced.reindexed || synced.removed) logger.info(synced, 'brain index resynced from disk')
    const embedded = await embedPendingChunks()
    if (embedded) logger.info({ embedded }, 'brain chunks embedded')
}

export async function maintainBrainIfDue(): Promise<void> {
    const now = Date.now()
    if (now - lastRunAt < MAINTENANCE_INTERVAL_MS) return
    lastRunAt = now
    await maintainBrain().catch(err => logger.error({ err }, 'brain maintenance failed'))
}
