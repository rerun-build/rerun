import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { logger } from '../../lib/logger.js'
import { writeFileAtomic } from './files.js'
import type { StepIo } from './io.js'

// Frozen: data-dir step 19, see `steps/io.ts`. Since RER-1785 the engine signs each linked computer
// with the box key and reads one whose signature does not match with its settings locked. The
// computers written before that carry no signature: they are signed here once, as they are, so an
// update neither locks them nor loses what their owners set. An engine with no key signs nothing.

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Keys sorted at every depth, the serialization `remote/store.ts` signs and checks.
function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, inner) => (isObject(inner) ? Object.fromEntries(Object.keys(inner).sort().map(key => [key, inner[key]])) : inner))
}

const signatureOf = (key: string, payload: string): string => createHmac('sha256', key).update(payload).digest('base64url')

// The file is read and written as it is, never through a schema. One that does not read is left as it
// is, and so is a computer that already carries a signature.
export async function remoteComputersSigned(io: StepIo): Promise<void> {
    const key = process.env.RERUN_API_KEY
    if (!key) return
    const path = resolve(io.dataDir, 'remote', 'computers.json')
    let file: unknown
    try {
        file = JSON.parse(await readFile(path, 'utf8'))
    } catch {
        return
    }
    if (!isObject(file) || !Array.isArray(file.computers)) return
    let signed = 0
    const computers = file.computers.map((entry: unknown) => {
        if (!isObject(entry) || 'sig' in entry) return entry
        signed += 1
        return { ...entry, sig: signatureOf(key, canonicalJson(entry)) }
    })
    if (signed === 0) return
    await writeFileAtomic(path, `${JSON.stringify({ ...file, computers }, null, 4)}\n`, 0o600)
    logger.info({ signed }, 'linked computers signed with the box key')
}
