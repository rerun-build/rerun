import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-sign-in-end-'))

const sent = vi.hoisted(() => [] as unknown[])
vi.mock('../runtime/notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('../runtime/notify.js')>()), sendNotification: async (input: unknown) => void sent.push(input) }))

const { createConnection, updateConnectionKeys } = await import('./store.js')
const { recordCredentialRejected } = await import('./credential-rejections.js')
const { toSummary } = await import('./loader.js')
const { getConnection } = await import('./registry.js')

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.parse('2027-01-25T10:00:00.000Z')

let announce: typeof import('./claude-sign-in-end.js').announceEndingSignInsIfDue
let id: string

const endingIn = (ms: number) => updateConnectionKeys(id, { set: { CLAUDE_CODE_OAUTH_TOKEN: 'a', CLAUDE_CODE_OAUTH_SIGN_IN_ENDS_AT: String(NOW + ms) }, remove: [] })

// RER-2097: a Claude sign-in ends 27 to 30 days after it was made, and every routine on it with it.
beforeEach(async () => {
    vi.resetModules()
    sent.length = 0
    id = (await createConnection({ name: 'Claude', provider: 'claude', models: ['opus'], extraModels: [], keys: { CLAUDE_CODE_OAUTH_TOKEN: 'a' } })).id
    ;({ announceEndingSignInsIfDue: announce } = await import('./claude-sign-in-end.js'))
    return async () => (await import('./store.js')).deleteConnection(id)
})

it('gives the end of the sign-in with the connection, and nothing when it is unknown', async () => {
    expect(toSummary(await getConnection(id))).not.toHaveProperty('signInEndsAt')
    await endingIn(DAY)
    expect(toSummary(await getConnection(id)).signInEndsAt).toBe('2027-01-26T10:00:00.000Z')
})

it('tells the hub in the last three days, once a day', async () => {
    await endingIn(4 * DAY)
    await announce(NOW)
    expect(sent).toEqual([])

    await announce(NOW + DAY)
    expect(sent).toEqual([expect.objectContaining({ event: 'box.connection.sign_in_ending', agentId: null, message: 'claude', metadata: { connectionId: id } })])

    await announce(NOW + DAY + 2 * HOUR)
    expect(sent).toHaveLength(1)
    await announce(NOW + 2 * DAY)
    expect(sent).toHaveLength(2)
})

it('says nothing of a sign-in already refused, nor of one whose end is unknown', async () => {
    await announce(NOW)
    await endingIn(DAY)
    recordCredentialRejected(id)
    await announce(NOW + 2 * HOUR)
    expect(sent).toEqual([])
})
