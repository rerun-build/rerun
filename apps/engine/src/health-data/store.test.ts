import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-health-store-'))

const { randomBytes } = await import('node:crypto')
const { beforeEach, describe, expect, it } = await import('vitest')
const { existsSync } = await import('node:fs')
const { readFile, rm } = await import('node:fs/promises')
const { healthDir, memberHealthPath } = await import('../config/paths.js')
const { resetKeyringForTests, setDataKeysForTests } = await import('../secrets/keyring.js')
const { SealedSecretError } = await import('../secrets/seal.js')
const { addHealthDays, forgetHealthAgent, forgetHealthData, healthSharedWith, readHealthSharing, setHealthSharing, sweepHealthDataIfDue } = await import('./store.js')
type EngineSetHealthSharing = import('@rerun/contracts').EngineSetHealthSharing
type HealthDay = import('@rerun/contracts').HealthDay

const NOW = new Date('2026-12-29T10:00:00Z')

const sharing = (over: Partial<EngineSetHealthSharing> = {}): EngineSetHealthSharing => ({ source: 'health-connect', deviceId: 'phone-1', kinds: ['steps', 'sleep'], access: { everyone: false, agentIds: ['maya'] }, personName: 'Ana', ...over })
const day = (date: string, steps: number | null, over: Partial<HealthDay> = {}): HealthDay => ({ date, steps, sleep: null, heart: null, workouts: [], ...over })
const send = (days: HealthDay[], over: { deviceId?: string; timezone?: string } = {}, person = 'u-1') => addHealthDays(person, { deviceId: 'phone-1', timezone: 'Europe/Paris', days, ...over }, NOW)

beforeEach(async () => {
    resetKeyringForTests()
    await rm(healthDir(), { recursive: true, force: true })
})

describe('health data store', () => {
    it('keeps the days sent, each new one replacing the one before', async () => {
        await setHealthSharing('u-1', sharing())
        await send([day('2026-12-28', 5000), day('2026-12-29', 100)])
        await send([day('2026-12-29', 900)])
        const [ana] = await healthSharedWith('maya', NOW)
        expect(ana!.days.map(d => [d.date, d.steps])).toEqual([['2026-12-28', 5000], ['2026-12-29', 900]])
        expect(ana!.syncedAt).toBe(NOW.toISOString())
    })

    it('keeps the last 30 days, today included, and lets the older ones go as time passes', async () => {
        await setHealthSharing('u-1', sharing())
        await send([day('2026-11-29', 1), day('2026-11-30', 2), day('2026-12-29', 3)])
        expect((await healthSharedWith('maya', NOW))[0]!.days.map(d => d.date)).toEqual(['2026-11-30', '2026-12-29'])
        expect((await healthSharedWith('maya', new Date('2026-12-30T10:00:00Z')))[0]!.days.map(d => d.date)).toEqual(['2026-12-29'])
    })

    it('never keeps a kind the person did not share, and drops one they stop sharing', async () => {
        await setHealthSharing('u-1', sharing())
        const sleep = { minutes: 430, start: '2026-12-28T23:30', end: '2026-12-29T07:00' }
        await send([day('2026-12-29', 900, { sleep, heart: { resting: 55, average: 70, min: 48, max: 140 } })])
        expect((await healthSharedWith('maya', NOW))[0]!.days[0]).toMatchObject({ steps: 900, sleep, heart: null })
        await setHealthSharing('u-1', sharing({ kinds: ['steps'] }))
        expect((await healthSharedWith('maya', NOW))[0]!.days[0]).toMatchObject({ steps: 900, sleep: null })
    })

    it('only gives it to the coworkers chosen, or to all of them', async () => {
        await setHealthSharing('u-1', sharing())
        expect(await healthSharedWith('leo', NOW)).toEqual([])
        await setHealthSharing('u-1', sharing({ access: { everyone: true, agentIds: [] } }))
        expect(await healthSharedWith('leo', NOW)).toHaveLength(1)
    })

    it('starts over with another phone, and drops what the one before still sends', async () => {
        await setHealthSharing('u-1', sharing())
        await send([day('2026-12-29', 900)])
        await setHealthSharing('u-1', sharing({ deviceId: 'phone-2' }))
        expect((await healthSharedWith('maya', NOW))[0]!.days).toEqual([])
        expect((await send([day('2026-12-29', 900)])).sharing).toMatchObject({ deviceId: 'phone-2', syncedAt: null })
        expect((await healthSharedWith('maya', NOW))[0]!.days).toEqual([])
    })

    it('forgets everything once the person stops, and takes nothing after', async () => {
        await setHealthSharing('u-1', sharing())
        await send([day('2026-12-29', 900)])
        await forgetHealthData('u-1')
        expect(await readHealthSharing('u-1')).toEqual({ sharing: null })
        expect(await send([day('2026-12-29', 900)])).toEqual({ sharing: null })
        expect(await healthSharedWith('maya', NOW)).toEqual([])
    })

    it('takes a deleted coworker off, and leaves the others', async () => {
        await setHealthSharing('u-1', sharing({ access: { everyone: false, agentIds: ['maya', 'leo'] } }))
        await forgetHealthAgent('maya')
        expect((await readHealthSharing('u-1')).sharing!.access.agentIds).toEqual(['leo'])
    })

    it('is sealed on disk, and left out of a run while its key is missing', async () => {
        const key = { id: 'cccccccccccccccc', key: randomBytes(32) }
        await setDataKeysForTests([key])
        await setHealthSharing('u-1', sharing())
        await send([day('2026-12-29', 987654)])
        expect(await readFile(memberHealthPath('u-1'), 'utf8')).not.toContain('987654')
        expect(await healthSharedWith('maya', NOW)).toHaveLength(1)
        resetKeyringForTests()
        expect(await healthSharedWith('maya', NOW)).toEqual([])
        await expect(readHealthSharing('u-1')).rejects.toBeInstanceOf(SealedSecretError)
    })

    // The sweep keeps the time of its last pass for the whole file: each test runs later than the one before.
    describe('sweepHealthDataIfDue', () => {
        const onDisk = async (person = 'u-1') => JSON.parse(await readFile(memberHealthPath(person), 'utf8')).days.map((d: HealthDay) => d.date)

        it('deletes from the disk the days a quiet phone left, once an hour', async () => {
            await setHealthSharing('u-1', sharing())
            await setHealthSharing('u-new', sharing({ deviceId: 'phone-9' }))
            await send([day('2026-11-30', 1), day('2026-12-01', 2), day('2026-12-29', 3)])
            await sweepHealthDataIfDue(new Date('2026-12-30T10:00:00Z'))
            expect(await onDisk()).toEqual(['2026-12-01', '2026-12-29'])
            await send([day('2026-11-30', 1)])
            await sweepHealthDataIfDue(new Date('2026-12-30T10:59:00Z'))
            expect(await onDisk()).toEqual(['2026-11-30', '2026-12-01', '2026-12-29'])
            await sweepHealthDataIfDue(new Date('2026-12-30T11:00:00Z'))
            expect(await onDisk()).toEqual(['2026-12-01', '2026-12-29'])
            await sweepHealthDataIfDue(new Date('2027-01-28T10:00:00Z'))
            expect(existsSync(memberHealthPath('u-1'))).toBe(false)
            expect((await readHealthSharing('u-new')).sharing).toMatchObject({ syncedAt: null })
        })

        it('skips a file it cannot open, and goes on to the next', async () => {
            await setDataKeysForTests([{ id: 'dddddddddddddddd', key: randomBytes(32) }])
            await setHealthSharing('u-1', sharing())
            await send([day('2026-12-29', 1)])
            resetKeyringForTests()
            await setHealthSharing('u-2', sharing())
            await send([day('2026-12-29', 1)], {}, 'u-2')
            await sweepHealthDataIfDue(new Date('2027-03-01T10:00:00Z'))
            expect(existsSync(memberHealthPath('u-1'))).toBe(true)
            expect(existsSync(memberHealthPath('u-2'))).toBe(false)
        })
    })
})
