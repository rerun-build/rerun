import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-cli-'))
delete process.env.RERUN_KIMI_PATH

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { createHash } = await import('node:crypto')
const { existsSync, statSync } = await import('node:fs')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { c: tarCreate } = await import('tar')
const { KIMI_SHA256, KIMI_VERSION, KimiUnavailableError, ensureKimiInstalled, installedKimiPath, kimiArchiveUrl, kimiAsset, kimiLoginArgs, kimiProcessEnv, updateInstalledKimi } = await import('./kimi-cli.js')
const { kimiToolsDir, noBrowserDir } = await import('../config/paths.js')

const asset = kimiAsset()!
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

async function archiveOf(body: string): Promise<{ bytes: Buffer; archive: string; binary: string }> {
    const dir = mkdtempSync(resolve(tmpdir(), 'kimi-archive-'))
    await writeFile(resolve(dir, 'kimi'), body, { mode: 0o755 })
    const file = resolve(dir, 'kimi.tar.gz')
    await tarCreate({ gzip: true, file, cwd: dir }, ['kimi'])
    const bytes = await readFile(file)
    return { bytes, archive: sha256(bytes), binary: sha256(body) }
}

const pinned = Object.fromEntries(Object.entries(KIMI_SHA256).map(([name, digests]) => [name, { ...digests }]))

afterEach(async () => {
    vi.restoreAllMocks()
    Object.assign(KIMI_SHA256, pinned)
    await rm(resolve(kimiToolsDir(KIMI_VERSION), '..'), { recursive: true, force: true })
})

describe('kimiAsset', () => {
    it('names the release asset of each machine Moonshot publishes for', () => {
        expect(kimiAsset('linux', 'x64')).toBe('linux-x64')
        expect(kimiAsset('linux', 'arm64')).toBe('linux-arm64')
        expect(kimiAsset('darwin', 'arm64')).toBe('darwin-arm64')
    })

    it('names none where there is none', () => {
        expect(kimiAsset('win32', 'x64')).toBeNull()
        expect(kimiAsset('linux', 'ia32')).toBeNull()
    })

    it('has both checksums for every asset it can name', () => {
        for (const name of ['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64']) {
            expect(KIMI_SHA256[name]?.archive).toMatch(/^[0-9a-f]{64}$/)
            expect(KIMI_SHA256[name]?.binary).toMatch(/^[0-9a-f]{64}$/)
        }
    })

    it('downloads from the release tag, encoded the way GitHub serves it', () => {
        expect(kimiArchiveUrl('linux-x64', '2.10.1')).toBe('https://github.com/MoonshotAI/kimi-code/releases/download/%40moonshot-ai/kimi-code%402.10.1/kimi-code-linux-x64.tar.gz')
    })
})

describe('kimiProcessEnv', () => {
    it('hands the CLI its own home and switches, never the engine variables', () => {
        process.env.RERUN_API_KEY = 'engine-secret'
        process.env.HTTPS_PROXY = 'http://proxy:3128'
        const vars = kimiProcessEnv('/data/connections/c/.kimi-code')
        expect(vars).toMatchObject({ HOME: '/data/connections/c/.kimi-code', KIMI_CODE_HOME: '/data/connections/c/.kimi-code', KIMI_CODE_NO_AUTO_UPDATE: '1', KIMI_DISABLE_TELEMETRY: '1', HTTPS_PROXY: 'http://proxy:3128' })
        expect(vars.RERUN_API_KEY).toBeUndefined()
        delete process.env.RERUN_API_KEY
        delete process.env.HTTPS_PROXY
    })

    it('puts the openers that open nothing first on the PATH', () => {
        expect(kimiProcessEnv('/h').PATH?.split(':')[0]).toBe(noBrowserDir())
    })

    it('signs in on kimi.ai', () => {
        expect(kimiLoginArgs()).toEqual(['login', '--region', 'global'])
    })
})

describe('ensureKimiInstalled', () => {
    it('downloads the pinned release, checks the archive and the binary, and writes the openers', async () => {
        const body = '#!/bin/sh\necho 2.10.1\n'
        const built = await archiveOf(body)
        KIMI_SHA256[asset] = { archive: built.archive, binary: built.binary }
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(built.bytes)))
        const path = await ensureKimiInstalled()
        expect(path).toBe(installedKimiPath())
        expect(String(fetchMock.mock.calls[0]![0])).toBe(kimiArchiveUrl(asset))
        expect(await readFile(path, 'utf8')).toBe(body)
        expect(statSync(path).mode & 0o111).toBeTruthy()
        for (const opener of ['open', 'xdg-open']) {
            expect(await readFile(resolve(noBrowserDir(), opener), 'utf8')).toBe('#!/bin/sh\nexit 0\n')
            expect(statSync(resolve(noBrowserDir(), opener)).mode & 0o777).toBe(0o755)
        }
        await ensureKimiInstalled()
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('refuses an archive whose checksum is not the pinned one, and leaves nothing behind', async () => {
        const built = await archiveOf('tampered')
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(built.bytes)))
        await expect(ensureKimiInstalled()).rejects.toThrow(KimiUnavailableError)
        expect(existsSync(installedKimiPath())).toBe(false)
        expect(existsSync(kimiToolsDir(KIMI_VERSION))).toBe(false)
    })

    it('refuses a binary whose checksum is not the one of the manifest', async () => {
        const built = await archiveOf('swapped inside')
        KIMI_SHA256[asset] = { archive: built.archive, binary: sha256('the real one') }
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(built.bytes)))
        await expect(ensureKimiInstalled()).rejects.toThrow(/binary checksum mismatch/)
        expect(existsSync(kimiToolsDir(KIMI_VERSION))).toBe(false)
    })

    it('says so when the release cannot be downloaded', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 404, statusText: 'Not Found' }))
        await expect(ensureKimiInstalled()).rejects.toThrow(/Kimi Code download failed: 404/)
    })

    it('moves an older install to the pin and removes it, and leaves a box without one alone', async () => {
        expect(await updateInstalledKimi()).toBe('absent')
        await mkdir(kimiToolsDir('2.9.0'), { recursive: true })
        await writeFile(resolve(kimiToolsDir('2.9.0'), 'kimi'), 'old')
        const built = await archiveOf('new')
        KIMI_SHA256[asset] = { archive: built.archive, binary: built.binary }
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(built.bytes)))
        expect(await updateInstalledKimi()).toBe('updated')
        expect(existsSync(kimiToolsDir('2.9.0'))).toBe(false)
        expect(await updateInstalledKimi()).toBe('current')
    })
})
