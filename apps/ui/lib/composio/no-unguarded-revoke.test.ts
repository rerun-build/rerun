import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// A connected account id read from a box's registry is the box's word: the hub's Composio key acts
// for any user, so deleting an account by id alone lets one box revoke another tenant's grant
// (RER-1996). `deleteConnectedAccountOf` deletes across a workspace's projects with no owner check,
// so a box-provided id reaches it only through `revokeComposioAccount`, which first proves the
// account belongs to the Composio user the caller should run under.
//
// The bare client primitive `deleteConnectedAccount(project, id)` is out of this net on purpose: it
// takes an already-resolved project and an id the hub itself just created or sealed in the same
// request (a partial sign-in, an abandoned account), never one named by a registry.
const ROOT = join(__dirname, '../..')
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', '.turbo', 'coverage', 'cloud-oss'])

// Where the unguarded cross-project delete may still be named: its own definition, and the sign-in
// teardown that only ever passes an id the hub parked or sealed, never one from a box registry.
const ALLOWED = new Set(['lib/composio/project.ts', 'app/api/_services/vault-sign-in.service.ts'])

function sourceFiles(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) out.push(...sourceFiles(join(dir, entry.name)))
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
            out.push(join(dir, entry.name))
        }
    }
    return out
}

describe('Composio account revocation stays owner-checked', () => {
    it('never calls deleteConnectedAccountOf outside the owner-checked core and the sign-in teardown', () => {
        const offenders = sourceFiles(ROOT)
            .filter(file => /\bdeleteConnectedAccountOf\s*\(/.test(readFileSync(file, 'utf8')))
            .map(file => relative(ROOT, file))
            .filter(file => !ALLOWED.has(file))
            .sort()
        expect(offenders).toEqual([])
    })
})
