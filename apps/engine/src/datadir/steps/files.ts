import { existsSync } from 'node:fs'
import { chmod, lstat, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { customAlphabet } from 'nanoid'
import { logger } from '../../lib/logger.js'
import type { StepIo } from './io.js'
import { agentsDir, configPath } from './layout.js'

// Frozen: how the steps read and wrote files, see `steps/io.ts`.

export const newId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 21)

export const nowIso = () => new Date().toISOString()

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT'

export async function listDirOrEmpty(dir: string): Promise<string[]> {
    try {
        return await readdir(dir)
    } catch (err) {
        if (!isMissing(err)) logger.warn({ dir, err: (err as Error).message }, 'data-dir migration: folder left unread')
        return []
    }
}

// Checked with lstat first: a link planted among the files must never have its target's mode
// changed. A missing path is nothing to do; any other failure is logged and skipped, so one stray
// file does not keep the engine from booting.
export async function chmodRegular(path: string, mode: number, kind: 'file' | 'dir'): Promise<void> {
    try {
        const info = await lstat(path)
        if (kind === 'file' ? !info.isFile() : !info.isDirectory()) return
        await chmod(path, mode)
    } catch (err) {
        if (!isMissing(err)) logger.warn({ path, err: (err as Error).message }, 'data-dir migration: mode left as is')
    }
}

// Renamed from a temp file of its own, so a reader never sees half of it, at the mode asked for
// whatever the umask.
export async function writeFileAtomic(path: string, content: string, mode?: number): Promise<void> {
    const tmp = `${path}.${newId()}.tmp`
    try {
        await writeFile(tmp, content, { encoding: 'utf8', mode })
        if (mode !== undefined) await chmod(tmp, mode)
        await rename(tmp, path)
    } catch (err) {
        await rm(tmp, { force: true }).catch(() => {})
        throw err
    }
}

export function parseEnvFile(text: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const eq = trimmed.indexOf('=')
        if (eq === -1) continue
        const key = trimmed.slice(0, eq).trim()
        let value = trimmed.slice(eq + 1).trim()
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
        out[key] = value
    }
    return out
}

const SEALED_ENV_KEY = 'RERUN_SEALED_V1'

export function serializeEnv(env: Record<string, string>): string {
    return Object.entries(env)
        .map(([k, v]) => {
            if (!k || /[=\r\n]/.test(k)) throw new Error(`Invalid environment variable name: ${JSON.stringify(k)}`)
            if (k.trim() === SEALED_ENV_KEY) throw new Error(`${SEALED_ENV_KEY} is a name the engine keeps for itself.`)
            const value = v.trim()
            if (/[\r\n]/.test(value)) throw new Error(`The value of ${k} cannot contain a line break.`)
            return `${k}=${value}`
        })
        .join('\n')
}

export async function readEnvFile(io: StepIo, path: string): Promise<Record<string, string>> {
    return parseEnvFile((await io.readSecretFile(path)) ?? '')
}

export async function writeEnvFile(path: string, env: Record<string, string>): Promise<void> {
    await writeFileAtomic(path, serializeEnv(env), 0o600)
}

export async function listAgentIdsOnDisk(root: string): Promise<string[]> {
    if (!existsSync(agentsDir(root))) return []
    const entries = await readdir(agentsDir(root), { withFileTypes: true })
    return entries.filter(e => e.isDirectory() && existsSync(configPath(root, e.name))).map(e => e.name)
}
