import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { chmod, mkdir, readdir, rename, rm, statfs } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { x as untar } from 'tar'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'

// A vendor CLI a box downloads on demand, at the version an engine release pins (Antigravity, Kimi
// Code): one folder per version under the data dir's `tools/`, which the backups leave out.
export type PinnedCliSpec = {
    name: string
    version: string
    binary: string
    // The variable naming a developer's own binary, or a test's fake: used as it is, never downloaded.
    configuredVar: 'RERUN_AGY_PATH' | 'RERUN_KIMI_PATH'
    toolsDir: (version: string) => string
    // The release asset this machine runs, or null where the vendor publishes none.
    asset: () => string | null
    archiveUrl: (asset: string, version: string) => string
    // Read at install time, so a test can pin the digest of the archive it serves.
    archiveSha256: (asset: string) => string | undefined
    // The digest of the binary itself, where the vendor publishes one beside the archive's.
    binarySha256?: (asset: string) => string | undefined
    freeBytesNeeded: number
    unavailable: (message: string) => Error
}

export type PinnedCli = {
    installedPath: (version?: string) => string
    path: () => string
    installed: () => boolean
    runsHere: () => boolean
    ensureInstalled: () => Promise<string>
    updateInstalled: () => Promise<'absent' | 'current' | 'updated'>
}

export function sha256Of(file: string): Promise<string> {
    return new Promise((resolveHash, reject) => {
        const hash = createHash('sha256')
        createReadStream(file)
            .on('data', chunk => hash.update(chunk))
            .on('error', reject)
            .on('end', () => resolveHash(hash.digest('hex')))
    })
}

// The variables a box passes on to a vendor CLI: the network settings an install may need to reach the
// vendor, nothing of the engine's own (its keys, the hub's token): the CLI hands its environment to
// whatever it runs.
const PASSED_THROUGH = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'TZ', 'LANG']

export function passedThroughEnv(): Record<string, string> {
    return Object.fromEntries(PASSED_THROUGH.flatMap(name => (process.env[name] ? [[name, process.env[name]!]] : [])))
}

export function pinnedCli(spec: PinnedCliSpec): PinnedCli {
    const configuredPath = () => env()[spec.configuredVar]
    const installedPath = (version = spec.version) => join(spec.toolsDir(version), spec.binary)
    const path = () => configuredPath() || installedPath()
    const versionsRoot = () => resolve(spec.toolsDir(spec.version), '..')

    async function assertRoom(dir: string): Promise<void> {
        const stats = await statfs(dir).catch(() => null)
        if (stats && stats.bavail * stats.bsize < spec.freeBytesNeeded) throw spec.unavailable(`Not enough free disk space to install ${spec.name} (${Math.round(spec.freeBytesNeeded / 1024 / 1024)} MB needed)`)
    }

    async function download(url: string, target: string): Promise<void> {
        const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) })
        if (!response.ok || !response.body) throw spec.unavailable(`${spec.name} download failed: ${response.status} ${response.statusText}`)
        await pipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(target, { mode: 0o600 }))
    }

    // Older pins left on disk would add hundreds of megabytes each.
    async function removeOtherVersions(): Promise<void> {
        for (const entry of await readdir(versionsRoot()).catch(() => [])) {
            if (entry !== spec.version) await rm(join(versionsRoot(), entry), { recursive: true, force: true })
        }
    }

    async function install(): Promise<string> {
        const asset = spec.asset()
        if (!asset) throw spec.unavailable(`${spec.name} publishes no CLI for ${process.platform} ${process.arch}`)
        const target = spec.toolsDir(spec.version)
        const staging = `${target}.staging-${process.pid}`
        const binary = join(staging, spec.binary)
        await rm(staging, { recursive: true, force: true })
        await mkdir(staging, { recursive: true, mode: 0o755 })
        try {
            await assertRoom(staging)
            const archive = join(staging, `${asset}.tar.gz`)
            const startedAt = Date.now()
            await download(spec.archiveUrl(asset, spec.version), archive)
            const digest = await sha256Of(archive)
            if (digest !== spec.archiveSha256(asset)) throw spec.unavailable(`${spec.name} archive checksum mismatch for ${asset}: ${digest}`)
            await untar({ file: archive, cwd: staging, filter: entry => entry === spec.binary || entry === `./${spec.binary}` })
            await rm(archive, { force: true })
            if (!existsSync(binary)) throw spec.unavailable(`The ${spec.name} archive holds no ${spec.binary} binary`)
            const expectedBinary = spec.binarySha256?.(asset)
            if (expectedBinary && (await sha256Of(binary)) !== expectedBinary) throw spec.unavailable(`${spec.name} binary checksum mismatch for ${asset}`)
            await chmod(binary, 0o755)
            await rm(target, { recursive: true, force: true })
            await rename(staging, target)
            logger.info({ cli: spec.name, version: spec.version, asset, ms: Date.now() - startedAt }, 'vendor CLI installed')
        } catch (error) {
            await rm(staging, { recursive: true, force: true })
            throw error
        }
        await removeOtherVersions()
        return installedPath()
    }

    let installing: Promise<string> | null = null

    // Only a box that connects the vendor's plan downloads it: on the first sign-in, and on the first
    // run after a restore. One download at a time.
    async function ensureInstalled(): Promise<string> {
        const configured = configuredPath()
        if (configured) {
            if (!existsSync(configured)) throw spec.unavailable(`${spec.configuredVar} points to nothing: ${configured}`)
            return configured
        }
        if (existsSync(installedPath())) return installedPath()
        installing ??= install().finally(() => {
            installing = null
        })
        return installing
    }

    // What the boot does: a box that has the CLI moves to the pin, one that never connected the plan
    // stays without it.
    async function updateInstalled(): Promise<'absent' | 'current' | 'updated'> {
        if (configuredPath()) return 'current'
        if (existsSync(installedPath())) return 'current'
        const others = (await readdir(versionsRoot()).catch(() => [])).filter(entry => !entry.includes('.staging-'))
        if (others.length === 0) return 'absent'
        await ensureInstalled()
        return 'updated'
    }

    return {
        installedPath,
        path,
        installed: () => existsSync(path()),
        runsHere: () => Boolean(configuredPath()) || spec.asset() !== null,
        ensureInstalled,
        updateInstalled,
    }
}
