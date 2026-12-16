import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-cli-'))
delete process.env.RERUN_AGY_PATH

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { createHash } = await import('node:crypto')
const { existsSync } = await import('node:fs')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { c: tarCreate } = await import('tar')
const { AGY_SHA256, AGY_VERSION, AgyUnavailableError, agyAcpArgs, agyAsset, agyProcessEnv, ensureAgyInstalled, installedAgyPath, installedAgyVersion, updateInstalledAgy } = await import('./agy-cli.js')
const { agyToolsDir } = await import('../config/paths.js')

const asset = agyAsset()!

async function archiveOf(body: string): Promise<{ bytes: Buffer; sha256: string }> {
    const dir = mkdtempSync(resolve(tmpdir(), 'agy-archive-'))
    await writeFile(resolve(dir, 'antigravity'), body, { mode: 0o755 })
    const file = resolve(dir, 'agy.tar.gz')
    await tarCreate({ gzip: true, file, cwd: dir }, ['antigravity'])
    const bytes = await readFile(file)
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
}

const pinned = { ...AGY_SHA256 }

afterEach(async () => {
    vi.restoreAllMocks()
    Object.assign(AGY_SHA256, pinned)
    await rm(resolve(agyToolsDir(AGY_VERSION), '..'), { recursive: true, force: true })
})

describe('agyAsset', () => {
    it('names the release asset of each machine Google publishes for', () => {
        expect(agyAsset('linux', 'x64', false)).toBe('linux_x64')
        expect(agyAsset('linux', 'arm64', true)).toBe('linux_arm64_musl')
        expect(agyAsset('darwin', 'arm64', false)).toBe('mac_arm64')
    })

    it('names none where there is none', () => {
        expect(agyAsset('darwin', 'x64', false)).toBeNull()
        expect(agyAsset('win32', 'x64', false)).toBeNull()
        expect(agyAsset('linux', 'ia32', false)).toBeNull()
    })

    it('has a checksum for every asset it can name on Linux', () => {
        for (const name of ['linux_x64', 'linux_arm64', 'linux_x64_musl', 'linux_arm64_musl', 'mac_arm64']) expect(AGY_SHA256[name]).toMatch(/^[0-9a-f]{64}$/)
    })
})

describe('agyProcessEnv', () => {
    it('hands the CLI its own home and switches, never the engine variables', () => {
        process.env.RERUN_API_KEY = 'engine-secret'
        process.env.HTTPS_PROXY = 'http://proxy:3128'
        const vars = agyProcessEnv('/data/connections/c/.agy')
        expect(vars).toMatchObject({ HOME: '/data/connections/c/.agy', AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true', HTTPS_PROXY: 'http://proxy:3128' })
        expect(vars.RERUN_API_KEY).toBeUndefined()
        expect(vars.SSH_CONNECTION).toBeUndefined()
        expect(agyProcessEnv('/h', { signIn: true }).SSH_CONNECTION).toBe('127.0.0.1 0 127.0.0.1 0')
        delete process.env.RERUN_API_KEY
        delete process.env.HTTPS_PROXY
    })

    it('points the CLI at its state with an absolute folder', () => {
        expect(agyAcpArgs('/h', ['--login'])).toEqual(['acp', '--gemini-dir=/h/.gemini', '--app-data-dir=antigravity-cli', '--disable-telemetry', '--login'])
    })
})

describe('ensureAgyInstalled', () => {
    it('downloads the pinned release, checks it and installs the binary', async () => {
        const archive = await archiveOf('#!/bin/sh\necho 1.5.32\n')
        AGY_SHA256[asset] = archive.sha256
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(archive.bytes)))
        expect(installedAgyVersion()).toBeNull()
        const path = await ensureAgyInstalled()
        expect(path).toBe(installedAgyPath())
        expect(String(fetchMock.mock.calls[0]![0])).toBe(`https://github.com/google-antigravity/antigravity-cli/releases/download/${AGY_VERSION}/agy_cli_${asset}.tar.gz`)
        expect(await readFile(path, 'utf8')).toContain('echo 1.5.32')
        expect(installedAgyVersion()).toBe(AGY_VERSION)
        await ensureAgyInstalled()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('refuses an archive whose checksum is not the pinned one, and leaves nothing behind', async () => {
        const archive = await archiveOf('tampered')
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(archive.bytes)))
        await expect(ensureAgyInstalled()).rejects.toThrow(AgyUnavailableError)
        expect(existsSync(installedAgyPath())).toBe(false)
        expect(existsSync(agyToolsDir(AGY_VERSION))).toBe(false)
    })

    it('says so when the release cannot be downloaded', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 404, statusText: 'Not Found' }))
        await expect(ensureAgyInstalled()).rejects.toThrow(/download failed: 404/)
    })

    it('moves an older install to the pin and removes it, and leaves a box without one alone', async () => {
        expect(await updateInstalledAgy()).toBe('absent')
        await mkdir(agyToolsDir('1.5.20'), { recursive: true })
        await writeFile(resolve(agyToolsDir('1.5.20'), 'antigravity'), 'old')
        const archive = await archiveOf('new')
        AGY_SHA256[asset] = archive.sha256
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(archive.bytes)))
        expect(await updateInstalledAgy()).toBe('updated')
        expect(existsSync(agyToolsDir('1.5.20'))).toBe(false)
        expect(await updateInstalledAgy()).toBe('current')
    })
})
