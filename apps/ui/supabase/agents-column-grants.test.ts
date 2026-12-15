import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MIGRATIONS = join(__dirname, '../../../supabase/migrations')

// From this migration on, `agents` is written column by column by a signed-in client.
const COLUMN_GRANTS_SINCE = '20261215153817_coworker_email.sql'

const AGENTS = String.raw`(?:"?public"?\.)?"?agents"?`

function migrationsSince(): string[] {
    const files = readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql') && name >= COLUMN_GRANTS_SINCE).sort()
    return files.map(file => readFileSync(join(MIGRATIONS, file), 'utf8'))
}

// The email columns a signed-in client may insert or update: the hub alone writes them, after its
// own access check, so none of them is ever granted.
function grantedEmailColumns(migrations: string[]): string[] {
    const granted: string[] = []
    for (const migration of migrations) {
        const sql = migration.replace(/--.*$/gm, '')
        const grants = new RegExp(String.raw`grant\s+([^;]*?)\bon\s+(?:table\s+)?${AGENTS}\s+to\s+[^;]*\b(?:authenticated|anon)\b`, 'gi')
        for (const grant of sql.matchAll(grants)) {
            for (const privilege of grant[1].matchAll(/\b(insert|update|all)\b\s*(?:\(([^)]*)\))?/gi)) {
                const columns = privilege[2]?.split(',').map(column => column.trim().replace(/"/g, '')) ?? ['<every column>']
                granted.push(...columns.filter(column => column === '<every column>' || column.startsWith('email_')))
            }
        }
    }
    return granted
}

describe('the email columns of agents', () => {
    it('start from the migration that writes them column by column', () => {
        expect(readdirSync(MIGRATIONS)).toContain(COLUMN_GRANTS_SINCE)
    })

    it('are never written by a signed-in client', () => {
        expect(grantedEmailColumns(migrationsSince())).toEqual([])
    })

    it('catch a grant that lets one through', () => {
        expect(grantedEmailColumns(['grant insert (id, name, email_local_part) on table public.agents to authenticated;'])).toEqual(['email_local_part'])
        expect(grantedEmailColumns(['grant select (id), update on public.agents to authenticated;'])).toEqual(['<every column>'])
        expect(grantedEmailColumns(['grant select (id, email_local_part) on table public.agents to authenticated;'])).toEqual([])
    })
})
