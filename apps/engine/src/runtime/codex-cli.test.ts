import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
    layout: 'monorepo' as 'monorepo' | 'release' | 'image',
    configured: '' as string | undefined,
    versionOutput: '' as string | Error,
    // The packages `require.resolve` finds, when a test stands in for node_modules.
    packages: null as Record<string, string> | null,
    requiredFrom: [] as string[],
}))

const execFileSync = vi.hoisted(() =>
    vi.fn((command: string, args: string[]) => {
        if (command === 'sh' && args[1] === 'command -v codex') return '/usr/local/bin/codex\n'
        if (args.at(-1) === '--version') {
            if (state.versionOutput instanceof Error) throw state.versionOutput
            return state.versionOutput
        }
        return ''
    }),
)

vi.mock('./layout.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./layout.js')>()),
    detectLayout: () => ({ kind: state.layout, root: '/opt/rerun', packageDir: '/opt/rerun/current' }),
}))
vi.mock('../config/env.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../config/env.js')>()),
    env: () => ({ RERUN_CODEX_PATH: state.configured }),
}))
vi.mock('node:child_process', () => ({ execFileSync }))
vi.mock('node:module', async importOriginal => {
    const actual = await importOriginal<typeof import('node:module')>()
    const createRequire = (from: string | URL) => {
        if (!state.packages) return actual.createRequire(from)
        const packages = state.packages
        state.requiredFrom.push(String(from))
        const resolveId = (id: string) => {
            const found = packages[id]
            if (!found) throw new Error(`Cannot find module '${id}'`)
            return found
        }
        return Object.assign(() => undefined, { resolve: resolveId })
    }
    const mocked = { ...actual, createRequire }
    return { ...mocked, default: mocked }
})

const { CODEX_VERSION, codexCommand, codexHasAgentsSwitch, codexHasAppDefaults, codexOffPin, codexPath, parseCodexVersion } = await import('./codex-cli.js')

const ENGINE_DIR = resolve(import.meta.dirname, '../..')
const REPO_DIR = resolve(ENGINE_DIR, '../..')
const BOX_INSTALLER = 'cloud/infra/engine/install.sh'
const read = (file: string) => readFileSync(resolve(REPO_DIR, file), 'utf8')
const writtenPins = (file: string): string[] => [...read(file).matchAll(/@openai\/codex@(\d[^"\s]*)/g)].map(match => match[1]!)

beforeEach(() => {
    state.layout = 'monorepo'
    state.configured = ''
    state.versionOutput = `codex-cli ${CODEX_VERSION}\n`
    state.packages = null
    state.requiredFrom = []
    execFileSync.mockClear()
})

// The version is written once, in cli-pins.json: a copy elsewhere would stay behind the next bump.
describe('CODEX_VERSION', () => {
    it('is what the image reads from the pins of the release', () => {
        expect(writtenPins('apps/engine/Dockerfile')).toEqual([])
        expect(read('apps/engine/Dockerfile')).toContain('dist/runtime/cli-pins.json')
    })

    // The installer of Rerun Cloud's boxes lives in the private cloud/ folder.
    it.skipIf(!existsSync(resolve(REPO_DIR, BOX_INSTALLER)))('is what a new box reads from the pins of the release', () => {
        expect(writtenPins(BOX_INSTALLER)).toEqual([])
        expect(read(BOX_INSTALLER)).toContain('dist/runtime/cli-pins.json')
    })
})

describe('codexPath', () => {
    it("leaves a checkout on the provider's own copy: the global codex there is the developer's", () => {
        expect(codexPath()).toBeUndefined()
    })

    it('takes the configured path on any layout', () => {
        state.configured = '/srv/codex/bin/codex.js'
        expect(codexPath()).toBe('/srv/codex/bin/codex.js')
    })

    it('takes the global install update-cli-tools keeps at the pin on a release and an image', () => {
        state.layout = 'release'
        expect(codexPath()).toBe('/usr/local/bin/codex')
        state.layout = 'image'
        expect(codexPath()).toBe('/usr/local/bin/codex')
    })
})

describe('codexOffPin', () => {
    it('is only ever true of a version it could read', () => {
        expect(codexOffPin(null)).toBe(false)
        expect(codexOffPin(CODEX_VERSION)).toBe(false)
        expect(codexOffPin('0.159.3')).toBe(true)
    })
})

describe('codexHasAgentsSwitch', () => {
    it('is true from the first Codex that reads `[agents].enabled`, the pinned one included', () => {
        expect(codexHasAgentsSwitch('0.145.0')).toBe(true)
        expect(codexHasAgentsSwitch(CODEX_VERSION)).toBe(true)
    })

    it('is false for an older Codex, which refuses to start on that key, and for one it could not read', () => {
        expect(codexHasAgentsSwitch('0.144.6')).toBe(false)
        expect(codexHasAgentsSwitch(null)).toBe(false)
    })
})

describe('codexHasAppDefaults', () => {
    it('is true from the Codex the app settings were read back against, the pinned one included', () => {
        expect(codexHasAppDefaults('0.171.0')).toBe(true)
        expect(codexHasAppDefaults(CODEX_VERSION)).toBe(true)
    })

    it('is false for an older Codex, the one the provider carries included, and for one it could not read', () => {
        expect(codexHasAppDefaults('0.170.2')).toBe(false)
        expect(codexHasAppDefaults('0.144.6')).toBe(false)
        expect(codexHasAppDefaults(null)).toBe(false)
    })
})

describe('parseCodexVersion', () => {
    it('reads the version from `codex --version` and from the app-server user agent', () => {
        expect(parseCodexVersion('codex-cli 0.166.0\n')).toBe('0.166.0')
        expect(parseCodexVersion('rerun-engine/0.159.3 (Ubuntu 24.4.0; x86_64) unknown (rerun-engine; 1)')).toBe('0.159.3')
        expect(parseCodexVersion('codex-cli 0.167.0-alpha.4')).toBe('0.167.0-alpha.4')
    })

    it('answers null for anything else', () => {
        expect(parseCodexVersion('')).toBeNull()
        expect(parseCodexVersion('command not found')).toBeNull()
    })
})

describe('codexCommand', () => {
    it('runs a configured JavaScript entry point with node', () => {
        state.configured = '/srv/codex/bin/codex.js'
        expect(codexCommand()).toEqual({ cmd: 'node', args: ['/srv/codex/bin/codex.js'] })
        state.configured = '/srv/codex/bin/codex.CJS'
        expect(codexCommand()).toEqual({ cmd: 'node', args: ['/srv/codex/bin/codex.CJS'] })
    })

    it('runs a configured binary, and the global install of a release, as they are', () => {
        state.configured = '/srv/codex/bin/codex'
        expect(codexCommand()).toEqual({ cmd: '/srv/codex/bin/codex', args: [] })
        state.configured = ''
        state.layout = 'release'
        expect(codexCommand()).toEqual({ cmd: '/usr/local/bin/codex', args: [] })
    })

    it('runs on a checkout the copy of Codex the provider depends on, resolved from the provider itself', () => {
        const provider = '/repo/node_modules/ai-sdk-provider-codex-cli/dist/index.js'
        state.packages = {
            'ai-sdk-provider-codex-cli': provider,
            '@openai/codex/package.json': '/repo/node_modules/.pnpm/@openai+codex/node_modules/@openai/codex/package.json',
        }
        expect(codexCommand()).toEqual({ cmd: 'node', args: ['/repo/node_modules/.pnpm/@openai+codex/node_modules/@openai/codex/bin/codex.js'] })
        expect(state.requiredFrom[1]).toBe(provider)
    })

    it('falls back to the codex on the PATH when the provider carries no copy', () => {
        state.packages = {}
        expect(codexCommand()).toEqual({ cmd: 'codex', args: [] })
    })
})

describe('codexHasAgentsSwitch of the running Codex', () => {
    const binDir = mkdtempSync(resolve(tmpdir(), 'rerun-codex-bin-'))
    const versionReads = (binary: string) => execFileSync.mock.calls.filter(([command, args]) => command === binary && args.includes('--version')).length
    const binary = (name: string) => {
        const path = resolve(binDir, name)
        writeFileSync(path, '#!/bin/sh\n')
        state.configured = path
        return path
    }

    it('asks `--version` once per binary', () => {
        const path = binary('once')
        expect(codexHasAgentsSwitch()).toBe(true)
        expect(codexHasAgentsSwitch()).toBe(true)
        expect(versionReads(path)).toBe(1)
    })

    it('asks again once an update has replaced the file', () => {
        const path = binary('updated')
        expect(codexHasAgentsSwitch()).toBe(true)

        const replacement = resolve(binDir, 'updated.next')
        writeFileSync(replacement, '#!/bin/sh\n# older\n')
        renameSync(replacement, path)
        state.versionOutput = 'codex-cli 0.144.6\n'

        expect(codexHasAgentsSwitch()).toBe(false)
        expect(versionReads(path)).toBe(2)
    })

    it('does not keep a read that failed', () => {
        const path = binary('flaky')
        state.versionOutput = new Error('spawn EAGAIN')
        expect(codexHasAgentsSwitch()).toBe(false)

        state.versionOutput = 'codex-cli 0.150.0\n'
        expect(codexHasAgentsSwitch()).toBe(true)
        expect(codexHasAgentsSwitch()).toBe(true)
        expect(versionReads(path)).toBe(2)
    })

    it('reads the version of a JavaScript entry point through node', () => {
        const path = binary('codex.js')
        expect(codexHasAgentsSwitch()).toBe(true)
        expect(execFileSync).toHaveBeenCalledWith('node', [path, '--version'], expect.objectContaining({ timeout: 10_000 }))
    })
})
