import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-member-routes-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { describe, expect, it, beforeAll } = await import('vitest')
const { MEMBER_INSTRUCTIONS_MAX } = await import('@rerun/contracts')
const { createServer } = await import('../server.js')
const { migrate } = await import('../../db/migrate.js')
const { listMembers } = await import('../../db/repos/members.js')

const app = createServer()

function send(method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}

beforeAll(async () => {
    await migrate()
})

describe('/members/:id/instructions', () => {
    it('answers null for a member who never set any', async () => {
        const res = await send('GET', '/members/u-new/instructions')
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ instructions: null })
    })

    it('saves them tidied and reads them back, without counting the member among the people who wrote', async () => {
        const put = await send('PUT', '/members/u-ana/instructions', { instructions: '  Never call me by my first name.\r\n' })
        expect(put.status).toBe(200)
        expect(await put.json()).toEqual({ instructions: 'Never call me by my first name.' })
        expect(await (await send('GET', '/members/u-ana/instructions')).json()).toEqual({ instructions: 'Never call me by my first name.' })
        expect((await listMembers()).map(member => member.id)).not.toContain('u-ana')
    })

    it('clears them with an empty text', async () => {
        await send('PUT', '/members/u-bo/instructions', { instructions: 'Formal, please.' })
        await send('PUT', '/members/u-bo/instructions', { instructions: '   ' })
        expect(await (await send('GET', '/members/u-bo/instructions')).json()).toEqual({ instructions: null })
    })

    it('refuses a text over the limit or that is not a text', async () => {
        expect((await send('PUT', '/members/u-cy/instructions', { instructions: 'x'.repeat(MEMBER_INSTRUCTIONS_MAX + 1) })).status).toBe(400)
        expect((await send('PUT', '/members/u-cy/instructions', { instructions: 42 })).status).toBe(400)
        expect(await (await send('GET', '/members/u-cy/instructions')).json()).toEqual({ instructions: null })
    })

    it('refuses a member id over 64 characters', async () => {
        expect((await send('GET', `/members/${'x'.repeat(65)}/instructions`)).status).toBe(400)
    })
})

describe('/members/:id/health-data', () => {
    const sharing = { source: 'apple-health', deviceId: 'phone-1', kinds: ['steps'], access: { everyone: false, agentIds: ['maya'] }, personName: 'Ana' }
    const today = new Date().toISOString().slice(0, 10)
    const day = { date: today, steps: 4200, sleep: null, heart: null, workouts: [] }

    it('answers that nothing is shared at first', async () => {
        expect(await (await send('GET', '/members/h-new/health-data')).json()).toEqual({ sharing: null })
    })

    it('shares, takes the days of the phone that shares, and forgets it all', async () => {
        expect((await send('PUT', '/members/h-ana/health-data', sharing)).status).toBe(200)
        const sent = await send('POST', '/members/h-ana/health-data/days', { deviceId: 'phone-1', timezone: 'UTC', days: [day] })
        expect(sent.status).toBe(200)
        const { sharing: kept } = (await sent.json()) as { sharing: { syncedAt: string | null } }
        expect(kept).toMatchObject({ source: 'apple-health', deviceId: 'phone-1', kinds: ['steps'], access: { everyone: false, agentIds: ['maya'] } })
        expect(kept.syncedAt).not.toBeNull()
        expect(await (await send('DELETE', '/members/h-ana/health-data')).json()).toEqual({ sharing: null })
        expect(await (await send('GET', '/members/h-ana/health-data')).json()).toEqual({ sharing: null })
    })

    it('refuses what is not a sharing, a day or a time zone', async () => {
        expect((await send('PUT', '/members/h-bo/health-data', { ...sharing, kinds: [] })).status).toBe(400)
        expect((await send('PUT', '/members/h-bo/health-data', { ...sharing, source: 'elsewhere' })).status).toBe(400)
        await send('PUT', '/members/h-bo/health-data', sharing)
        expect((await send('POST', '/members/h-bo/health-data/days', { deviceId: 'phone-1', timezone: 'Mars/Olympus', days: [day] })).status).toBe(400)
        expect((await send('POST', '/members/h-bo/health-data/days', { deviceId: 'phone-1', timezone: 'UTC', days: [{ ...day, date: 'yesterday' }] })).status).toBe(400)
    })

    it('refuses a member id that leaves the folder', async () => {
        expect((await send('PUT', `/members/${encodeURIComponent('../x')}/health-data`, sharing)).status).toBe(400)
    })
})
