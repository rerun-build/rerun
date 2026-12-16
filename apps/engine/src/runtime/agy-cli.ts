import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { chmod, mkdir, readdir, rename, rm, statfs } from 'node:fs/promises'
import { arch, platform } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { x as untar } from 'tar'
import { env } from '../config/env.js'
import { agyToolsDir } from '../config/paths.js'
import { logger } from '../lib/logger.js'

// The one Antigravity CLI a box runs a Google AI plan on. It ships five or six times a week: the pin
// moves with an engine release, after the live test (`antigravity.live.test.ts`). Its own updater is
// switched off (`AGY_CLI_DISABLE_AUTO_UPDATE`): it renames the running binary under a live process.
export const AGY_VERSION = '1.5.32'

// The `digest` GitHub publishes for each asset of the release (the archive holds one file, `antigravity`).
export const AGY_SHA256: Record<string, string> = {
    linux_x64: 'e27ebe5049e0dd31d5d7340ac02375e15cacc892e879050343ad2446ffb35a5b',
    linux_arm64: '81645d3773b58e47a172b714110cc86ac98ff3533d60bd6169b736234817fa32',
    linux_x64_musl: '0c083a2d9686a8a765dd4b855739021449af76d77edd764b0ca83389503e8d8e',
    linux_arm64_musl: '10106a35c3f8bc5a70eebc2b24282d01b93b115d425867e095a5509dc51a5717',
    mac_arm64: '635d63a0ef40890a9f5ed2079278925e3de568ae543e777309ead23b33699c82',
}

const RELEASE_URL = 'https://github.com/google-antigravity/antigravity-cli/releases/download'
const BINARY = 'antigravity'

// The archive is 126 MB and unpacks to 355 MB; the CLI unpacks itself again at each start.
const FREE_BYTES_NEEDED = 1_250 * 1024 * 1024

export class AgyUnavailableError extends Error {}

function isMusl(): boolean {
    return ['/lib/ld-musl-x86_64.so.1', '/lib/ld-musl-aarch64.so.1'].some(path => existsSync(path))
}

// The asset this machine runs, or null where Google publishes none (a Windows box, an Intel Mac).
export function agyAsset(os = platform(), cpu = arch(), musl = os === 'linux' && isMusl()): string | null {
    const machine = cpu === 'x64' ? 'x64' : cpu === 'arm64' ? 'arm64' : null
    if (!machine) return null
    if (os === 'linux') return `linux_${machine}${musl ? '_musl' : ''}`
    if (os === 'darwin' && machine === 'arm64') return 'mac_arm64'
    return null
}

// A machine Google publishes no CLI for runs Google AI only on a binary of its own (`RERUN_AGY_PATH`).
export function agyRunsHere(): boolean {
    return Boolean(env().RERUN_AGY_PATH) || agyAsset() !== null
}

export function installedAgyPath(version = AGY_VERSION): string {
    return join(agyToolsDir(version), BINARY)
}

// The configured path first (a developer's own `agy`, a test's fake), then the pinned install.
export function agyPath(): string {
    return env().RERUN_AGY_PATH || installedAgyPath()
}

export function agyInstalled(): boolean {
    return existsSync(agyPath())
}

export function installedAgyVersion(): string | null {
    if (env().RERUN_AGY_PATH) return existsSync(env().RERUN_AGY_PATH!) ? AGY_VERSION : null
    return existsSync(installedAgyPath()) ? AGY_VERSION : null
}

function sha256Of(file: string): Promise<string> {
    return new Promise((resolveHash, reject) => {
        const hash = createHash('sha256')
        createReadStream(file)
            .on('data', chunk => hash.update(chunk))
            .on('error', reject)
            .on('end', () => resolveHash(hash.digest('hex')))
    })
}

async function assertRoom(dir: string): Promise<void> {
    const stats = await statfs(dir).catch(() => null)
    if (stats && stats.bavail * stats.bsize < FREE_BYTES_NEEDED) throw new AgyUnavailableError(`Not enough free disk space to install Antigravity (${Math.round(FREE_BYTES_NEEDED / 1024 / 1024)} MB needed)`)
}

async function download(url: string, target: string): Promise<void> {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) })
    if (!response.ok || !response.body) throw new AgyUnavailableError(`Antigravity download failed: ${response.status} ${response.statusText}`)
    await pipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(target, { mode: 0o600 }))
}

// Older pins left on disk would add 355 MB each.
async function removeOtherVersions(keep: string): Promise<void> {
    const root = resolve(agyToolsDir(keep), '..')
    for (const entry of await readdir(root).catch(() => [])) {
        if (entry !== keep) await rm(join(root, entry), { recursive: true, force: true })
    }
}

async function install(version: string): Promise<string> {
    const asset = agyAsset()
    if (!asset) throw new AgyUnavailableError(`Antigravity publishes no CLI for ${platform()} ${arch()}`)
    const expected = AGY_SHA256[asset]
    const target = agyToolsDir(version)
    const staging = `${target}.staging-${process.pid}`
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging, { recursive: true, mode: 0o755 })
    try {
        await assertRoom(staging)
        const archive = join(staging, `${asset}.tar.gz`)
        const startedAt = Date.now()
        await download(`${RELEASE_URL}/${version}/agy_cli_${asset}.tar.gz`, archive)
        const digest = await sha256Of(archive)
        if (digest !== expected) throw new AgyUnavailableError(`Antigravity archive checksum mismatch for ${asset}: ${digest}`)
        await untar({ file: archive, cwd: staging, filter: path => path === BINARY || path === `./${BINARY}` })
        await rm(archive, { force: true })
        if (!existsSync(join(staging, BINARY))) throw new AgyUnavailableError('The Antigravity archive holds no antigravity binary')
        await chmod(join(staging, BINARY), 0o755)
        await rm(target, { recursive: true, force: true })
        await rename(staging, target)
        logger.info({ version, asset, ms: Date.now() - startedAt }, 'antigravity CLI installed')
    } catch (error) {
        await rm(staging, { recursive: true, force: true })
        throw error
    }
    await removeOtherVersions(version)
    return join(target, BINARY)
}

let installing: Promise<string> | null = null

// Only a box that connects a Google AI plan downloads it: on the first sign-in, and on the first run
// after a restore (the backups leave `tools/` out). One download at a time.
export async function ensureAgyInstalled(): Promise<string> {
    const configured = env().RERUN_AGY_PATH
    if (configured) {
        if (!existsSync(configured)) throw new AgyUnavailableError(`RERUN_AGY_PATH points to nothing: ${configured}`)
        return configured
    }
    const path = installedAgyPath()
    if (existsSync(path)) return path
    installing ??= install(AGY_VERSION).finally(() => {
        installing = null
    })
    return installing
}

// What `update-cli-tools` does for Antigravity: a box that has it moves to the pin, one that never
// connected Google stays without it.
export async function updateInstalledAgy(): Promise<'absent' | 'current' | 'updated'> {
    if (env().RERUN_AGY_PATH) return 'current'
    if (existsSync(installedAgyPath())) return 'current'
    const root = resolve(agyToolsDir(AGY_VERSION), '..')
    const others = (await readdir(root).catch(() => [])).filter(entry => !entry.includes('.staging-'))
    if (others.length === 0) return 'absent'
    await ensureAgyInstalled()
    return 'updated'
}

// The variables a box passes on: the network settings an install may need to reach Google, nothing of
// the engine's own (its keys, the hub's token): `agy` hands its environment to whatever it runs.
const PASSED_THROUGH = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'TZ', 'LANG']

// `SSH_CONNECTION` makes a sign-in print its link instead of opening a browser.
export function agyProcessEnv(home: string, { signIn = false }: { signIn?: boolean } = {}): NodeJS.ProcessEnv {
    const passed = Object.fromEntries(PASSED_THROUGH.flatMap(name => (process.env[name] ? [[name, process.env[name]!]] : [])))
    return {
        ...passed,
        HOME: home,
        PATH: '/usr/local/bin:/usr/bin:/bin',
        TERM: 'dumb',
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
        AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
        ...(signIn ? { SSH_CONNECTION: '127.0.0.1 0 127.0.0.1 0' } : {}),
    }
}

// `--gemini-dir` must be absolute: a relative one falls back to the real home without a word.
export function agyAcpArgs(home: string, extra: string[] = []): string[] {
    return ['acp', `--gemini-dir=${resolve(home, '.gemini')}`, '--app-data-dir=antigravity-cli', '--disable-telemetry', ...extra]
}
