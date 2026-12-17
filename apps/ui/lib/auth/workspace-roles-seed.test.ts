import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_ROLE_KEYS, DEFAULT_ROLE_PERMISSIONS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations')

// The last migration that seeds the default roles: the lists a new workspace starts with.
function seededLists(): Map<string, string[]> {
    const file = readdirSync(MIGRATIONS)
        .filter(name => name.endsWith('.sql'))
        .sort()
        .reverse()
        .find(name => /function\s+public\.seed_workspace_roles\s*\(/.test(readFileSync(join(MIGRATIONS, name), 'utf8')))
    if (!file) throw new Error('no migration seeds the default roles')
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8')
    const lists = new Map<string, string[]>()
    for (const match of sql.matchAll(/\('(\w+)',\s*array\[([^\]]*)\]::text\[\]\)/g)) lists.set(match[1], [...match[2].matchAll(/'([^']+)'/g)].map(key => key[1]))
    return lists
}

describe('the default roles of the database', () => {
    it('seeds every workspace with the lists of @rerun/contracts', () => {
        const lists = seededLists()
        expect([...lists.keys()].sort()).toEqual([...DEFAULT_ROLE_KEYS].sort())
        for (const key of DEFAULT_ROLE_KEYS) expect([...(lists.get(key) ?? [])].sort()).toEqual([...DEFAULT_ROLE_PERMISSIONS[key]].sort())
    })
})
