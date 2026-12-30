import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// A sign-in parked for an app is finished only with what its callback handed the browser that came
// back through it, and a Composio tool acts only through the account a finished sign-in pinned.

const APP_ROOT = join(__dirname, '../..')
const CLOUD_SRC = join(APP_ROOT, '../../cloud/packages/cloud/src')
const ROOTS = [join(APP_ROOT, 'app'), join(APP_ROOT, 'lib'), join(APP_ROOT, 'ee'), join(APP_ROOT, 'cloud-oss'), join(APP_ROOT, 'trigger'), CLOUD_SRC].filter(existsSync)

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (name === 'node_modules' || name.startsWith('.')) return []
        if (statSync(path).isDirectory()) return sources(path)
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
    })
}

const FILES = ROOTS.flatMap(sources).map(path => ({ path: relative(APP_ROOT, path), text: readFileSync(path, 'utf8') }))

const filesMatching = (pattern: RegExp) =>
    FILES.filter(file => pattern.test(file.text))
        .map(file => file.path)
        .sort()

const sourceOf = (path: string) => FILES.find(file => file.path === path)?.text ?? ''

describe('a parked sign-in', () => {
    // One module holds the table and one service claims through it, and that module draws the claim as it
    // parks and checks it as it is claimed: no other path finishes a sign-in with what the link carried.
    it('is finished only through the one module that draws and checks its claim', () => {
        expect(filesMatching(/['"`]oauth_pending_grants['"`]/)).toEqual(['lib/oauth/pending-grant.ts'])
        expect(filesMatching(/\bclaimSignIn\(/)).toEqual(['app/api/_services/oauth-claim.service.ts', 'lib/oauth/pending-grant.ts'])
        const gate = sourceOf('lib/oauth/pending-grant.ts')
        expect(gate).toMatch(/\bdrawSignInClaim\(/)
        expect(gate).toMatch(/\bsameClaimHash\(/)
    })

    it('never hands its row id to the app as the claim', () => {
        expect(filesMatching(/\bclaim\s*[:=]\s*[\w.?]*\.jti\b/)).toEqual([])
    })
})

describe('a Vault entry', () => {
    // A token is written where its address is checked, or where a managed provider sets that address.
    it('takes the token of a sign-in only through the module that checks its address', () => {
        expect(filesMatching(/\bputVaultToken\(/)).toEqual(['app/api/_services/vault-sign-in.service.ts', 'lib/engine/vault-client.ts', 'lib/vault/tokens.ts'])
        expect(sourceOf('app/api/_services/vault-sign-in.service.ts')).toMatch(/\bputVaultToken\([^\n]*\bmanagedTokenBundle\(/)
    })

    it('changes the servers of an entry only where their host is compared, or never changes it', () => {
        const writers = filesMatching(/\bpatchVaultItem\(/).filter(path => /\bmcpServers\b/.test(sourceOf(path)))
        const compareHosts = ['app/api/_services/vault-install.service.ts', 'lib/vault/install.ts']
        const keepHosts = ['app/api/_services/services.service.ts', 'app/api/_services/vault.service.ts', 'lib/services/registry.ts', 'lib/vault/empty-entry.ts']
        expect(writers).toEqual([...compareHosts, ...keepHosts].sort())
        for (const path of compareHosts) expect(sourceOf(path)).toMatch(/\bsameMcpHost\(/)
    })
})

describe('a Composio tool', () => {
    it('is executed only through the client that names the acting account', () => {
        expect(filesMatching(/\/tools\/execute\//)).toEqual(['lib/composio/client.ts'])
        expect(sourceOf('lib/composio/client.ts')).toMatch(/connected_account_id:\s*account\.connectedAccountId/)
        expect(filesMatching(/\bexecuteTool\([^,()]+,[^,()]+,\s*userId\b/)).toEqual([])
    })
})
