import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-logins-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_LOG_LEVEL = 'fatal'
process.env.RERUN_DESKTOP = 'on'

const { afterEach, beforeAll, beforeEach, describe, expect, it, vi } = await import('vitest')
vi.mock('../../desktop/session.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../desktop/session.js')>()), desktopAvailable: () => true }))

const { readFile, rm } = await import('node:fs/promises')
const { createAgent } = await import('../../agents/factory.js')
const { agentProcessEnv } = await import('../../agents/process-env.js')
const { getAgent, unloadAgent } = await import('../../agents/registry.js')
const { buildSystemPrompt, systemPromptText } = await import('../../agents/systemPrompt.js')
const { vaultDir, vaultItemPath } = await import('../../config/paths.js')
const { migrate } = await import('../../db/migrate.js')
const { listAuditEvents } = await import('../../db/repos/audit.js')
const { logger } = await import('../../lib/logger.js')
const { withVaultFolded } = await import('../../vault/archive-view.js')
const { attachedLogins, loginSecrets } = await import('../../vault/logins.js')
const { attachVaultItem, createVaultItem, forgetVaultCache, listVaultItems, toVaultSummary } = await import('../../vault/store.js')
const { loginTools } = await import('./logins.js')
type RunContext = import('../../runtime/context.js').RunContext

const EMAIL = 'scout@acme.test'
const PORTAL = 'https://app.portal.test/register'

async function coworker(name: string, logins = true) {
    const { id } = await createAgent({ config: { name, displayName: name, tools: { logins } } as never })
    const load = async () => {
        unloadAgent(id)
        return getAgent(id)
    }
    const agent = await load()
    const tools = loginTools({ agent, sessionId: 's', logger } as unknown as RunContext)
    const call = (tool: 'login_create' | 'login_discard', input: unknown) => (tools[tool]!.execute as (input: unknown, options: unknown) => Promise<string>)(input, { toolCallId: 'c', messages: [] })
    return { id, agent, load, call, create: (input: Record<string, unknown> = {}) => call('login_create', { name: 'Portal', url: PORTAL, email: EMAIL, ...input }) }
}

const passwordOf = (agent: Awaited<ReturnType<typeof getAgent>>): string => Object.values(attachedLogins(agent)[0]!.env)[0]!

beforeAll(() => migrate())
beforeEach(async () => {
    await rm(vaultDir(), { recursive: true, force: true })
    forgetVaultCache()
})
afterEach(() => vi.useRealTimers())

describe('login_create', () => {
    it('saves the site, the email and a password nobody is told, for this coworker alone', async () => {
        const scout = await coworker('Scout')
        const answer = await scout.create()
        const [item] = await listVaultItems()
        expect(item!.config).toMatchObject({ kind: 'secret', name: 'Portal', label: EMAIL, login: { site: 'portal.test', passwordVar: 'LOGIN_PORTAL_TEST_PASSWORD' }, agentIds: [scout.id], sharedWithAll: false })
        const password = item!.env.LOGIN_PORTAL_TEST_PASSWORD!
        expect(password).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#%*\-_?]).{20}$/)
        expect(answer).toContain('LOGIN_PORTAL_TEST_PASSWORD')
        expect(answer).not.toContain(password)
        expect(JSON.stringify(await toVaultSummary(item!))).not.toContain(password)
        expect(await readFile(vaultItemPath(item!.id), 'utf8')).not.toContain(password)
    })

    it('keeps the password out of the shell, the prompt and an archive, and names the account in the next conversation', async () => {
        const scout = await coworker('Prompted')
        await scout.create()
        const agent = await scout.load()
        const password = passwordOf(agent)
        const prompt = systemPromptText(await buildSystemPrompt(agent))
        expect(prompt).toContain(`- Portal: ${EMAIL} on portal.test, password in LOGIN_PORTAL_TEST_PASSWORD`)
        for (const text of [prompt, JSON.stringify(agentProcessEnv(agent).env), JSON.stringify(withVaultFolded(agent))]) expect(text).not.toContain(password)
        expect(agentProcessEnv(agent).env).not.toHaveProperty('LOGIN_PORTAL_TEST_PASSWORD')
        expect(withVaultFolded(agent).env).not.toHaveProperty('LOGIN_PORTAL_TEST_PASSWORD')
        expect(loginSecrets(agent)).toContain(password)
    })

    it('says nothing of a login to a coworker whose switch is off, even one it is lent', async () => {
        const scout = await coworker('Lender')
        const other = await coworker('Off', false)
        await scout.create()
        await attachVaultItem((await listVaultItems())[0]!.id, other.id)
        const prompt = systemPromptText(await buildSystemPrompt(await other.load()))
        expect(prompt).not.toContain('LOGIN_PORTAL_TEST_PASSWORD')
        expect(prompt).not.toContain('<logins>')
    })

    it('gives back the login it already holds for this site and email, and makes another one for another email', async () => {
        const scout = await coworker('Twice')
        await scout.create()
        expect(await scout.create({ url: 'https://login.portal.test/', email: ` ${EMAIL.toUpperCase()} ` })).toContain('already have this account')
        expect(await listVaultItems()).toHaveLength(1)
        expect(await scout.create({ email: 'other@acme.test' })).toContain('LOGIN_PORTAL_TEST_PASSWORD_2')
        expect(await listVaultItems()).toHaveLength(2)
    })

    it('makes one login when asked twice at once', async () => {
        const scout = await coworker('Racing')
        await Promise.all([scout.create(), scout.create()])
        expect(await listVaultItems()).toHaveLength(1)
    })

    it('names the variable apart from the ones of every coworker, so a login can be lent to one that has its own', async () => {
        const [scout, other] = [await coworker('First'), await coworker('Second')]
        await Promise.all([scout.create(), other.create({ email: 'second@acme.test' })])
        const items = await listVaultItems()
        expect(items.map(item => item.config.login!.passwordVar).sort()).toEqual(['LOGIN_PORTAL_TEST_PASSWORD', 'LOGIN_PORTAL_TEST_PASSWORD_2'])
        await attachVaultItem(items.find(item => item.config.agentIds.includes(scout.id))!.id, other.id)
        expect(attachedLogins(await other.load())).toHaveLength(2)
    })

    it('says the password has not changed when asked again with other limits', async () => {
        const scout = await coworker('Again')
        await scout.create()
        const password = passwordOf(await scout.load())
        expect(await scout.create()).not.toContain('has not changed')
        expect(await scout.create({ symbols: false })).toMatch(/has not changed.*login_discard/)
        expect(passwordOf(await scout.load())).toBe(password)
    })

    it('takes a name no variable of the coworker has', async () => {
        const scout = await coworker('Named')
        await createVaultItem({ kind: 'secret', name: 'Typed by hand', env: { LOGIN_PORTAL_TEST_PASSWORD: 'by-hand' }, agentIds: [scout.id] })
        expect(await scout.create()).toContain('LOGIN_PORTAL_TEST_PASSWORD_2')
    })

    it('follows the limits of a site', async () => {
        const scout = await coworker('Strict')
        await scout.create({ length: 12, symbols: false })
        expect(passwordOf(await scout.load())).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9]{12}$/)
    })

    it('refuses an address no account can be tied to', async () => {
        const scout = await coworker('Nowhere')
        for (const url of ['http://portal.test/register', 'https://203.0.113.7/register', 'https://co.uk/', 'https://github.io/']) expect(await scout.create({ url }), url).toContain('Nothing was saved')
        expect(await listVaultItems()).toEqual([])
    })

    it('writes each login saved and removed to the audit log, without the password', async () => {
        const scout = await coworker('Logged')
        await scout.create()
        const password = passwordOf(await scout.load())
        await scout.call('login_discard', { variable: 'LOGIN_PORTAL_TEST_PASSWORD' })
        const { events } = await listAuditEvents({ from: '2000-01-01', to: '2999-01-01', limit: 2 })
        expect(events.map(event => event.action)).toEqual(['vaultAppRemoved', 'vaultAppAdded'])
        expect(events[1]).toMatchObject({ actor: { kind: 'coworker', id: scout.id, name: 'Logged' }, target: `Portal (${EMAIL})`, source: 'run' })
        expect(JSON.stringify(events)).not.toContain(password)
    })
})

describe('login_discard', () => {
    it('removes a login just saved, however its variable is written', async () => {
        const scout = await coworker('Undo')
        await scout.create()
        expect(await scout.call('login_discard', { variable: '${LOGIN_PORTAL_TEST_PASSWORD}' })).toContain('was removed')
        expect(await listVaultItems()).toEqual([])
    })

    it('leaves a login others use, one saved a day ago, and any other secret', async () => {
        const scout = await coworker('Careful')
        const other = await coworker('Borrower')
        const variable = 'LOGIN_PORTAL_TEST_PASSWORD'
        await scout.create()
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 60 * 60 * 1000 })
        expect(await scout.call('login_discard', { variable })).toContain('more than a day ago')
        vi.useRealTimers()
        await attachVaultItem((await listVaultItems())[0]!.id, other.id)
        expect(await scout.call('login_discard', { variable })).toContain('used by other coworkers')
        await createVaultItem({ kind: 'secret', name: 'Key', env: { FREE_KEY: 'free' }, agentIds: [scout.id] })
        expect(await scout.call('login_discard', { variable: 'FREE_KEY' })).toContain('You hold no login')
        expect(await listVaultItems()).toHaveLength(2)
    })
})
