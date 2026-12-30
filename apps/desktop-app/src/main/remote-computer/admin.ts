import { app } from 'electron'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sudoAcceptsPassword, systemSudo } from '../../worker/sudo-preauth'
import { keychainAvailable, decryptWithKeychain, encryptWithKeychain, writePrivateJson } from './secrets'

// The sudo password the owner lends to Admin commands. Kept only where the system's keychain encrypts
// it, never in a plain file, and never sent to a hub or an engine: the worker hands it to the sudo of a
// command that runs sudo, out of that command's reach (worker/sudo-preauth.ts). Windows has no sudo.

const passwordPath = () => join(app.getPath('userData'), 'remote-admin.json')

export const adminSupported = (): boolean => process.platform !== 'win32' && systemSudo() !== null && keychainAvailable()

export function sudoPassword(): string | null {
    if (!adminSupported()) return null
    try {
        const sealed = (JSON.parse(readFileSync(passwordPath(), 'utf8')) as { password?: unknown }).password
        return typeof sealed === 'string' ? decryptWithKeychain(sealed) : null
    } catch {
        return null
    }
}

// Kept only once sudo took it, so a typo never reaches a command.
export async function saveSudoPassword(password: string): Promise<boolean> {
    if (!adminSupported() || !password || password.length > 1024 || /[\r\n]/.test(password)) return false
    if (!(await sudoAcceptsPassword(password))) return false
    writePrivateJson(passwordPath(), { password: encryptWithKeychain(password) })
    return true
}

export function forgetSudoPassword(): void {
    rmSync(passwordPath(), { force: true })
}
