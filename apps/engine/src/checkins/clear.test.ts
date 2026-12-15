import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { CheckinLog } from './log.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-checkin-clear-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_DESKTOP = 'off'
process.env.RERUN_LOG_LEVEL = 'fatal'

const { beforeAll, describe, expect, it } = await import('vitest')
const { FOREMAN_AGENT_ID } = await import('@rerun/contracts')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { ensureForeman } = await import('../agents/foreman.js')
const { finishRun, setRunContext, startRun } = await import('../db/repos/runs.js')
const { clearCheckins, listReports, readCheckinLog, writeCheckinLog } = await import('./log.js')
const { promisesInLastDay } = await import('./run.js')

const app = createServer()
const send = (method: string, path: string) => app.request(path, { method })

async function checkin(log: CheckinLog, finished = true): Promise<string> {
    const run = await startRun(FOREMAN_AGENT_ID, `sess-${Math.random().toString(36).slice(2)}`)
    await setRunContext(FOREMAN_AGENT_ID, run.id, { provider: 'custom', model: 'scripted', triggerSource: 'checkin', triggerSlug: 'checkin' })
    await writeCheckinLog(run.id, log)
    if (finished) await finishRun(FOREMAN_AGENT_ID, run.id, null, 1)
    return run.id
}

type Listed = { checkins: Array<{ runId: string }> }
const listed = async () => ((await (await send('GET', `/agents/${FOREMAN_AGENT_ID}/checkins`)).json()) as Listed).checkins.map(entry => entry.runId)

beforeAll(async () => {
    await migrate()
    await ensureForeman()
}, 30_000)

describe('clearing the Recent list of check-ins', () => {
    let spoke = ''
    let underWay = ''

    it('empties the list but the check-in under way, which goes on', async () => {
        spoke = await checkin({ reason: 'pulse', note: 'Invoices keep failing.', title: 'Invoices keep failing', reportedTo: 'u-ana', announcedAt: new Date().toISOString() })
        await checkin({ reason: 'promise', note: 'Nothing new.' })
        underWay = await checkin({ reason: 'manual' }, false)
        expect(await listed()).toHaveLength(3)
        expect(await promisesInLastDay()).toBe(1)

        const res = await send('DELETE', `/agents/${FOREMAN_AGENT_ID}/checkins`)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ cleared: 2 })
        expect(await listed()).toEqual([underWay])
    })

    it('leaves the next check-ins nothing already said, while the promise cap still counts', async () => {
        expect(await listReports()).toEqual([])
        expect(await promisesInLastDay()).toBe(1)
        expect(await readCheckinLog(spoke)).toMatchObject({ title: 'Invoices keep failing', clearedAt: expect.any(String) })
    })

    it('shows the check-ins that come after it', async () => {
        await writeCheckinLog(underWay, { note: 'Nothing to say.' })
        await finishRun(FOREMAN_AGENT_ID, underWay, null, 1)
        const next = await checkin({ reason: 'manual', note: 'All quiet.' })
        expect(await listed()).toEqual([next, underWay])
    })

    it('keeps the check-in still being settled, and never loses what is written after', async () => {
        const settling = await checkin({ reason: 'manual' })
        await clearCheckins({ keep: settling })
        expect(await listed()).toEqual([settling])
        await clearCheckins()
        await writeCheckinLog(settling, { note: 'Late note.', announcedAt: new Date().toISOString() })
        expect(await readCheckinLog(settling)).toMatchObject({ note: 'Late note.', announcedAt: expect.any(String), clearedAt: expect.any(String) })
        expect(await listed()).toEqual([])
    })

    it('answers only for the Chief of Staff', async () => {
        expect((await send('DELETE', '/agents/agent-invoices/checkins')).status).toBe(404)
    })
})
