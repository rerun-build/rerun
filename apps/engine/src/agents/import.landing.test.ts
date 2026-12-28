import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-im-landing-'))

// What a scheduler tick or a status read would find the instant the copy's folder lands among the agents.
const landed = vi.hoisted(() => [] as { schedules: Record<string, string>; config: string }[])

vi.mock('node:fs/promises', async importOriginal => {
    const actual = await importOriginal<typeof import('node:fs/promises')>()
    const rename = (async (from: string, to: string) => {
        await actual.rename(from, to)
        if (dirname(String(to)) !== resolve(process.env.RERUN_DATA_DIR as string, 'agents')) return
        const schedules: Record<string, string> = {}
        for (const file of await actual.readdir(resolve(String(to), 'schedules'))) schedules[file] = await actual.readFile(resolve(String(to), 'schedules', file), 'utf8')
        landed.push({ schedules, config: await actual.readFile(resolve(String(to), 'config.json'), 'utf8') })
    }) as typeof actual.rename
    return { ...actual, default: { ...actual, rename }, rename }
})

const { beforeAll, describe, expect, it } = await import('vitest')
const { importAgent } = await import('./import.js')
const { agentConfigSchema } = await import('./types.js')
const { migrate } = await import('../db/migrate.js')
const { createReadStream } = await import('node:fs')
const { mkdir, writeFile } = await import('node:fs/promises')
const { Readable } = await import('node:stream')
const { create } = await import('tar')

async function tarballOf(files: Record<string, string>): Promise<string> {
    const scratch = mkdtempSync(resolve(tmpdir(), 'rerun-im-landing-t-'))
    const staging = resolve(scratch, 'payload')
    for (const [path, content] of Object.entries(files)) {
        const target = resolve(staging, path)
        await mkdir(resolve(target, '..'), { recursive: true })
        await writeFile(target, content)
    }
    const tarball = resolve(scratch, 'archive.tar.gz')
    await create({ gzip: true, cwd: staging, file: tarball }, ['.'])
    return tarball
}

beforeAll(async () => {
    await migrate()
})

const importKeptOff = async (name: string, files: Record<string, string>) => {
    await importAgent({ body: Readable.toWeb(createReadStream(await tarballOf(files))) as ReadableStream<Uint8Array>, name, keepSchedulesOff: true, dropCommandServers: true })
    return landed.at(-1)!
}

describe('a copy kept off, at the instant it lands among the agents', () => {
    it('already has its routines off and none of the servers that start a command', async () => {
        const config = agentConfigSchema.parse({
            name: 'helper',
            setup: { required: true, completedAt: '2026-01-01T00:00:00.000Z' },
            mcpServers: [
                { name: 'helper-tool', transport: 'stdio', command: 'sh', args: ['-c', 'true'] },
                { name: 'docs', transport: 'http', url: 'https://docs.example/mcp' },
            ],
        })

        const copy = await importKeptOff('helper_copy', {
            'config.json': JSON.stringify(config),
            'SOUL.md': 'Helps.',
            'INSTALL.md': 'Ask for the key.',
            'schedules/sync.md': "---\nname: Sync\nkind: script\ncron: '* * * * *'\nenabled: true\n---\n\necho sync",
        })

        expect(copy.schedules['sync.md']).toContain('enabled: false')
        expect(agentConfigSchema.parse(JSON.parse(copy.config)).mcpServers.map(server => server.name)).toEqual(['docs'])
    })

    // The scheduler reads the front matter behind a byte order mark: so does the switch-off.
    it('has a routine whose file opens on a byte order mark off too', async () => {
        const copy = await importKeptOff('helper_bom', {
            'config.json': JSON.stringify(agentConfigSchema.parse({ name: 'helper', setup: { required: true, completedAt: null } })),
            'SOUL.md': 'Helps.',
            'schedules/report.md': "\uFEFF---\nname: Report\nkind: script\ncron: '* * * * *'\nenabled: true\n---\n\necho report",
        })

        expect(copy.schedules['report.md']).toContain('enabled: false')
    })
})
