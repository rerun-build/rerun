import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-host-'))
const { describe, expect, it } = await import('vitest')
const { agyStateDir } = await import('../../config/paths.js')
const { pruneAgySessions } = await import('./host.js')

const OLD = '11111111-1111-4111-8111-111111111111'
const KEPT = '22222222-2222-4222-8222-222222222222'
const FRESH = '33333333-3333-4333-8333-333333333333'

function session(home: string, id: string, ageMs: number, now: number) {
    const conversations = resolve(agyStateDir(home), 'conversations')
    const brain = resolve(agyStateDir(home), 'brain', id)
    mkdirSync(conversations, { recursive: true })
    mkdirSync(brain, { recursive: true })
    for (const suffix of ['.db', '.db-wal']) {
        const file = resolve(conversations, `${id}${suffix}`)
        writeFileSync(file, 'x')
        utimesSync(file, new Date(now - ageMs), new Date(now - ageMs))
    }
    return { db: resolve(conversations, `${id}.db`), wal: resolve(conversations, `${id}.db-wal`), brain }
}

describe('pruneAgySessions', () => {
    it('removes the sessions no thread resumes once untouched for a day, and keeps the others', async () => {
        const home = mkdtempSync(resolve(tmpdir(), 'rerun-agy-prune-'))
        const now = Date.now()
        const old = session(home, OLD, 2 * 86_400_000, now)
        const kept = session(home, KEPT, 2 * 86_400_000, now)
        const fresh = session(home, FRESH, 60_000, now)
        await pruneAgySessions(home, new Set([KEPT]), now)
        expect([old.db, old.wal, old.brain].map(existsSync)).toEqual([false, false, false])
        expect([kept.db, kept.brain, fresh.db, fresh.brain].map(existsSync)).toEqual([true, true, true, true])
    })

    it('does nothing on a home with no session yet', async () => {
        await expect(pruneAgySessions(mkdtempSync(resolve(tmpdir(), 'rerun-agy-prune-')), new Set())).resolves.toBeUndefined()
    })
})
