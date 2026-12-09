import { safeStorage } from 'electron'
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// What this computer keeps secret for its links and its Admin commands: encrypted with the system's
// keychain (Keychain, DPAPI, libsecret), in files readable by this account only.

let keychain: boolean | null = null

// Asked once: on a Linux desktop without a keyring the question goes over D-Bus and can take seconds.
export function keychainAvailable(): boolean {
    keychain ??= safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
    return keychain
}

export const encryptWithKeychain = (secret: string): string => safeStorage.encryptString(secret).toString('base64')

export function decryptWithKeychain(sealed: string): string | null {
    try {
        return safeStorage.decryptString(Buffer.from(sealed, 'base64'))
    } catch {
        return null
    }
}

export function writePrivateJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 })
    chmodSync(temporary, 0o600)
    renameSync(temporary, path)
}
