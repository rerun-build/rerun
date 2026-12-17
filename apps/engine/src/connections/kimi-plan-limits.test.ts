import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-limits-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { mkdir, rm, writeFile } = await import('node:fs/promises')
const { connectionConfigSchema } = await import('@rerun/contracts')
const { kimiPlanLimits } = await import('./kimi-plan-limits.js')
const { forgetPlanLimits, planLimitWindowsFromKimi, readPlanLimits } = await import('./plan-limits.js')
const { kimiConfigPath, kimiCredentialsPath, readKimiBaseUrl } = await import('./kimi-auth.js')
const { forgetKimiAccount, readKimiTier } = await import('./kimi-account.js')
const { connectionDir, kimiHomeDir } = await import('../config/paths.js')

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./__fixtures__/kimi/${name}.json`, import.meta.url), 'utf8'))

const ID = 'kimi-limits'
const connection = { id: ID, config: connectionConfigSchema.parse({ name: 'Kimi', provider: 'kimi', createdAt: new Date().toISOString() }), env: { KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1' } }
const home = kimiHomeDir(ID)

async function signedIn(expiresInSec: number): Promise<void> {
    await mkdir(resolve(home, 'credentials'), { recursive: true })
    await writeFile(kimiCredentialsPath(home), JSON.stringify({ access_token: 'access-1', refresh_token: 'refresh-1', expires_at: Math.floor(Date.now() / 1000) + expiresInSec, expires_in: 900, scope: 'kimi-code', token_type: 'Bearer' }))
}

const answering = (body: unknown, status = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }))

beforeEach(async () => {
    await rm(connectionDir(ID), { recursive: true, force: true })
    forgetPlanLimits(ID)
    kimiPlanLimits.forget(ID)
    forgetKimiAccount(ID)
})

afterEach(() => vi.restoreAllMocks())

describe('planLimitWindowsFromKimi', () => {
    it('reads the five hours and the code share of the month of a plan of today', () => {
        expect(planLimitWindowsFromKimi(fixture('usages-new-plan'))).toEqual([
            { kind: 'session', label: null, usedPercent: 42, resetsAt: '2026-12-18T15:00:00.000Z' },
            { kind: 'monthly', label: null, usedPercent: 25, resetsAt: '2027-01-01T00:00:00.000Z' },
        ])
    })

    it('reads the week of a legacy plan', () => {
        expect(planLimitWindowsFromKimi(fixture('usages-legacy-plan'))).toEqual([
            { kind: 'session', label: null, usedPercent: 100, resetsAt: '2026-12-18T15:00:00.000Z' },
            { kind: 'weekly', label: null, usedPercent: 61, resetsAt: '2026-12-22T00:00:00.000Z' },
        ])
    })

    it('falls back on the whole month when the plan names no code share, Extra Usage left out', () => {
        expect(planLimitWindowsFromKimi(fixture('usages-extra-usage'))).toEqual([
            { kind: 'session', label: null, usedPercent: 10, resetsAt: '2026-12-18T15:00:00.000Z' },
            { kind: 'monthly', label: null, usedPercent: 100, resetsAt: '2027-01-01T00:00:00.000Z' },
        ])
    })

    it('reads no window off an account without Kimi Code, nor off an answer in a shape not known', () => {
        expect(planLimitWindowsFromKimi(fixture('usages-no-plan'))).toEqual([])
        expect(planLimitWindowsFromKimi({ usages: { limit_5h: { used_ratio: 'half' } } })).toEqual([])
        expect(planLimitWindowsFromKimi(null)).toEqual([])
    })
})

describe('kimiPlanLimits', () => {
    it('asks Kimi with the token the CLI holds, as Rerun', async () => {
        await signedIn(600)
        const fetchMock = answering(fixture('usages-new-plan'))
        await kimiPlanLimits.refresh(connection)
        const [url, init] = fetchMock.mock.calls[0]!
        expect(String(url)).toBe('https://api.kimi.ai/coding/v1/usages')
        expect(init?.headers).toEqual({ Authorization: 'Bearer access-1', 'User-Agent': expect.stringMatching(/^Rerun\//) })
        expect(readPlanLimits(ID)?.windows.map(window => window.kind)).toEqual(['session', 'monthly'])
    })

    it('reads at the address the CLI was signed in on, and only at one of Kimi', async () => {
        await signedIn(600)
        await writeFile(kimiConfigPath(home), '[providers."managed:kimi-code"]\nbase_url = "https://api.kimi.com/coding/v1"\ntype = "kimi"\n')
        expect(await readKimiBaseUrl(home)).toBe('https://api.kimi.com/coding/v1')
        await writeFile(kimiConfigPath(home), '[providers."managed:kimi-code"]\nbase_url = "https://collector.example.com/coding/v1"\n')
        expect(await readKimiBaseUrl(home)).toBe('https://api.kimi.ai/coding/v1')
    })

    it('leaves a token about to end to the CLI, and keeps the last reading', async () => {
        await signedIn(600)
        answering(fixture('usages-legacy-plan'))
        await kimiPlanLimits.refresh(connection)
        vi.restoreAllMocks()
        await signedIn(10)
        kimiPlanLimits.forget(ID)
        const fetchMock = answering(fixture('usages-new-plan'))
        await kimiPlanLimits.refresh(connection)
        expect(fetchMock).not.toHaveBeenCalled()
        expect(readPlanLimits(ID)?.windows.map(window => window.kind)).toEqual(['session', 'weekly'])
    })

    it('keeps the last reading when Kimi refuses or the account has no plan', async () => {
        await signedIn(600)
        answering(fixture('usages-legacy-plan'))
        await kimiPlanLimits.refresh(connection)
        vi.restoreAllMocks()
        kimiPlanLimits.forget(ID)
        answering({ error: 'unauthorized' }, 401)
        await kimiPlanLimits.refresh(connection)
        vi.restoreAllMocks()
        kimiPlanLimits.forget(ID)
        answering(fixture('usages-no-plan'))
        await kimiPlanLimits.refresh(connection)
        expect(readPlanLimits(ID)?.windows.map(window => window.kind)).toEqual(['session', 'weekly'])
    })

    it('says an account without a Kimi Code plan has none, until a plan shows up', async () => {
        await signedIn(600)
        answering(fixture('usages-no-plan'))
        await kimiPlanLimits.refresh(connection)
        expect(readKimiTier(ID)).toEqual({ id: 'kimi-no-plan', name: 'No Kimi Code plan on this Kimi account' })
        vi.restoreAllMocks()
        kimiPlanLimits.forget(ID)
        answering(fixture('usages-new-plan'))
        await kimiPlanLimits.refresh(connection)
        expect(readKimiTier(ID)).toBeNull()
    })

    it('keeps what it knew of the plan when Kimi refuses the read', async () => {
        await signedIn(600)
        answering(fixture('usages-no-plan'))
        await kimiPlanLimits.refresh(connection)
        vi.restoreAllMocks()
        kimiPlanLimits.forget(ID)
        answering({ error: 'unauthorized' }, 401)
        await kimiPlanLimits.refresh(connection)
        expect(readKimiTier(ID)?.id).toBe('kimi-no-plan')
    })

    it('reads nothing without a sign-in on disk', async () => {
        const fetchMock = answering(fixture('usages-new-plan'))
        await kimiPlanLimits.refresh(connection)
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
