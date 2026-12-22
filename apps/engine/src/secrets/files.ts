import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { dataKeys, scanSealedFiles } from './keyring.js'
import { openContent, sealContent, sealedKeyId, secretFileKind } from './seal.js'

// Every read of a credential file goes through here: a file in clear reads as it always did, a sealed
// one is opened with the keyring, and one that cannot be opened throws `SealedSecretError`, never an
// empty content. Absent: null.
export async function readSecretFile(path: string): Promise<string | null> {
    if (!existsSync(path)) return null
    return openContent(await readFile(path, 'utf8'), secretFileKind(path), dataKeys())
}

// For the Vault, read where a run builds a shell's environment, which cannot wait.
export function readSecretFileSync(path: string): string | null {
    if (!existsSync(path)) return null
    return openContent(readFileSync(path, 'utf8'), secretFileKind(path), dataKeys())
}

// Readable by the engine's uid only, written whole or not at all. In clear, unless `seal` asks for it
// and the engine holds a key: then sealed with the first key of the keyring, the one the app seals with.
// Only the Vault asks, for its variables and its sign-in tokens (RER-1627): every engine since 02/12/2026
// opens a sealed file, the rest is still written in clear for an older engine it may be rolled back to.
export async function writeSecretFile(path: string, content: string, { seal = false }: { seal?: boolean } = {}): Promise<void> {
    const key = seal ? dataKeys()[0] : undefined
    await writeFileAtomic(path, key ? sealContent(content, secretFileKind(path), key) : content, { mode: 0o600 })
    if (key) scanSealedFiles()
}

// A file written in clear, sealed as it is once the engine holds a key. False for a file absent, empty or
// already sealed.
export async function sealFileInPlace(path: string): Promise<boolean> {
    if (!dataKeys().length || !existsSync(path)) return false
    const content = readFileSync(path, 'utf8')
    if (!content.trim() || sealedKeyId(content, secretFileKind(path)) !== null) return false
    await writeSecretFile(path, content, { seal: true })
    return true
}
