import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-sound-chat-only-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { agentDir, agentsDir, configPath, dataVersionPath } = await import('../config/paths.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')

const CHAT_ONLY_TOOLS = { filesystem: false, shared: false, shell: false, web: false, memory: true, db: false, sharedDb: false, skills: true, schedule: false, trigger: false, delegate: false, callAgent: false, team: true, createAgent: false, aiProviders: true, browser: false, vision: false, notify: true, askUser: true, requestApproval: true, suggestService: false, requestSecret: true, hub: false, cards: true, quickReplies: true, brain: true, computer: false, remoteComputers: false, paidData: false, meetings: false }
const chatOnly = (extra: Record<string, unknown> = {}) => ({ name: 'Writer', provider: 'codex', tools: CHAT_ONLY_TOOLS, selfImprovement: { enabled: false, allowToolInstall: true }, ...extra })

async function writeConfig(id: string, config: Record<string, unknown>): Promise<string> {
    await mkdir(agentDir(id), { recursive: true })
    const text = `${JSON.stringify(config, null, 4)}\n`
    await writeFile(configPath(id), text, { encoding: 'utf8', mode: 0o600 })
    return text
}

const readConfig = async (id: string) => JSON.parse(await readFile(configPath(id), 'utf8')) as { tools: Record<string, unknown> }

describe('v17 to v18: sound-chat-only', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'sound-chat-only')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(agentsDir(), { recursive: true, force: true })
    })

    it('switches Sound off for a coworker on Chat only, from v17, and keeps the rest of its file', async () => {
        await writeConfig('writer', chatOnly({ readOnly: false }))
        await writeDataVersion(17)
        await migrateDataDir()

        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await readConfig('writer')).toEqual({ ...chatOnly({ readOnly: false }), tools: { ...CHAT_ONLY_TOOLS, sound: false } })
        expect((await stat(configPath('writer'))).mode & 0o777).toBe(0o600)
    })

    it('counts a family the preset never wrote, as one from before it came', async () => {
        const older = Object.fromEntries(Object.entries(CHAT_ONLY_TOOLS).filter(([family]) => family !== 'meetings' && family !== 'remoteComputers'))
        await writeConfig('older', chatOnly({ tools: older }))
        await step.up()
        expect((await readConfig('older')).tools.sound).toBe(false)
    })

    it('switches it off for the Chief of Staff on Chat only, whose locked families stay on', async () => {
        await writeConfig('foreman', chatOnly({ kind: 'foreman', tools: { ...CHAT_ONLY_TOOLS, hub: true, callAgent: true, createAgent: true, suggestService: true }, selfImprovement: { enabled: true } }))
        await step.up()
        expect((await readConfig('foreman')).tools.sound).toBe(false)
    })

    it.each([
        ['on every default', { name: 'Default', provider: 'codex', tools: {} }],
        ['with a family Chat only switches off still on', chatOnly({ tools: { ...CHAT_ONLY_TOOLS, web: true } })],
        ['with its self-improvement still on', chatOnly({ selfImprovement: { enabled: true } })],
        ['on read only', chatOnly({ readOnly: true })],
        ['with Sound already written', chatOnly({ tools: { ...CHAT_ONLY_TOOLS, sound: true } })],
    ])('leaves a coworker %s as it is', async (_case, config) => {
        const text = await writeConfig('other', config)
        await step.up()
        expect(await readFile(configPath('other'), 'utf8')).toBe(text)
    })

    it('replays without harm, and leaves a file that does not read', async () => {
        await writeConfig('writer', chatOnly())
        await mkdir(agentDir('broken'), { recursive: true })
        await writeFile(configPath('broken'), '{ not json', 'utf8')

        await step.up()
        const once = await readFile(configPath('writer'), 'utf8')
        await step.up()

        expect(await readFile(configPath('writer'), 'utf8')).toBe(once)
        expect(await readFile(configPath('broken'), 'utf8')).toBe('{ not json')
    })
})
