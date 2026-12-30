import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-sign-in-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { migrate } = await import('../db/migrate.js')
const { vaultDir } = await import('../config/paths.js')
const { createAgent } = await import('../agents/factory.js')
const { createVaultItem, forgetVaultCache } = await import('./store.js')
const { offersVaultSignIn, vaultSignInServerCalled, vaultSignInStep } = await import('./runtime.js')

const URL_OF_ROMA = 'https://roma.test/mcp'
const CARD = 'call request_mcp_sign_in with name "roma-card" and end your turn'
const FROM_THE_VAULT = "ask the user to sign in to it from the workspace's Vault (workspace menu, Vault)"

const coworker = (name: string) => createAgent({ config: { name } })
const lendRoma = (agentIds: string[]) => createVaultItem({ kind: 'mcp', name: 'Roma', status: 'needs_auth', agentIds, oauth: { serverName: 'roma-card', url: URL_OF_ROMA }, mcpServers: [{ name: 'roma-card', url: URL_OF_ROMA }] })

async function chiefOfStaff() {
    const agent = await coworker('Chief')
    return { ...agent, config: { ...agent.config, kind: 'foreman' as const } }
}

beforeAll(() => migrate())

beforeEach(async () => {
    await rm(vaultDir(), { recursive: true, force: true })
    forgetVaultCache()
})

describe('the sign-in card of a custom server of the Vault (RER-1954)', () => {
    it('is offered to the coworker that was lent it, whatever it may install, and to no other', async () => {
        const [holder, other] = [await coworker('Holder'), await coworker('Other')]
        await lendRoma([holder.id])
        expect(offersVaultSignIn(holder, { inChat: false })).toBe(true)
        expect(vaultSignInStep('roma-card', holder)).toBe(CARD)
        expect(offersVaultSignIn(other, { inChat: true })).toBe(false)
        expect(vaultSignInStep('roma-card', other)).toBe(FROM_THE_VAULT)
    })

    it('is never offered to a delegate, which has nobody to show it to', async () => {
        const holder = await coworker('Delegating')
        await lendRoma([holder.id])
        const delegate = { ...holder, config: { ...holder.config, ephemeral: true } }
        expect(offersVaultSignIn(delegate, { inChat: true })).toBe(false)
        expect(vaultSignInStep('roma-card', delegate)).toBe(FROM_THE_VAULT)
    })

    it('reaches the whole Vault from the Chief of Staff, in a chat only', async () => {
        const foreman = await chiefOfStaff()
        await lendRoma([])
        expect(vaultSignInStep('roma-card', foreman)).toBe(CARD)
        expect(offersVaultSignIn(foreman, { inChat: true })).toBe(true)
        expect(offersVaultSignIn(foreman, { inChat: false })).toBe(false)
    })

    it('is found by the name of its entry, unless two go by it or the coworker was not lent it', async () => {
        const [foreman, other] = [await chiefOfStaff(), await coworker('Not lent')]
        await lendRoma([])
        expect(vaultSignInServerCalled(' ROMA ', foreman)).toBe('roma-card')
        expect(vaultSignInServerCalled('Roma', other)).toBeNull()
        await lendRoma([])
        expect(vaultSignInServerCalled('Roma', foreman)).toBeNull()
    })

    it('goes back to the Vault when two entries share the name, which the card cannot tell apart', async () => {
        const foreman = await chiefOfStaff()
        await lendRoma([])
        await lendRoma([])
        expect(vaultSignInStep('roma-card', foreman)).toBe(FROM_THE_VAULT)
    })
})
