import { app } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkerLink } from '../../shared/remote-worker'
import { keychainAvailable, decryptWithKeychain, encryptWithKeychain, writePrivateJson } from './secrets'

// The links of this computer, one per workspace, each with the token the hub gave it. The token is
// encrypted with the system's keychain (Keychain, DPAPI, libsecret). Where Linux has no keychain the
// file holds it as is, readable by this account only, and the app says so.

export type StoredLink = {
    computerId: string
    name: string
    handle: string
    workspaceId: number
    workspaceName: string
    hubOrigin: string
    linkedAt: string
    token: string
    encrypted: boolean
}

const FILE_NAME = 'remote-computers.json'

const linksPath = () => join(app.getPath('userData'), FILE_NAME)

export function readLinks(): StoredLink[] {
    try {
        const parsed = JSON.parse(readFileSync(linksPath(), 'utf8')) as { links?: unknown }
        return Array.isArray(parsed.links) ? (parsed.links as StoredLink[]).filter(link => typeof link?.computerId === 'string' && typeof link.token === 'string') : []
    } catch {
        return []
    }
}

function writeLinks(links: StoredLink[]): void {
    writePrivateJson(linksPath(), { links })
}

export function saveLink(link: Omit<StoredLink, 'token' | 'encrypted'>, token: string): void {
    const encrypted = keychainAvailable()
    const stored: StoredLink = { ...link, token: encrypted ? encryptWithKeychain(token) : token, encrypted }
    writeLinks([...readLinks().filter(existing => existing.computerId !== link.computerId && existing.workspaceId !== link.workspaceId), stored])
}

export function removeLink(computerId: string): StoredLink | null {
    const links = readLinks()
    const gone = links.find(link => link.computerId === computerId) ?? null
    if (gone) writeLinks(links.filter(link => link.computerId !== computerId))
    return gone
}

export function tokenOf(link: StoredLink): string | null {
    return link.encrypted ? decryptWithKeychain(link.token) : link.token
}

export function workerLinks(): WorkerLink[] {
    return readLinks().flatMap(link => {
        const token = tokenOf(link)
        return token ? [{ computerId: link.computerId, hubOrigin: link.hubOrigin, token }] : []
    })
}
