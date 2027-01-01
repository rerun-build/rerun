import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MIGRATIONS = join(__dirname, '../../../supabase/migrations')

// From this migration on, `workspaces` is readable column by column: a column added later that no
// `grant select` names makes every read of it by a signed-in client fail as a whole.
const COLUMN_GRANTS_SINCE = '20261207120100_organization_model_catalog.sql'

// Kept from the browser on purpose: the hub alone reads them.
const HIDDEN_COLUMNS = new Set(['model_key_sealed', 'model_key_hint', 'model_key_error', 'trial_extending_until', 'attribution', 'region', 'ai_data', 'wake_requested_at', 'store_subscription_id', 'store_account_token', 'store_environment', 'store_product_id', 'access_profile_id', 'ai_profile_id'])

const WORKSPACES = String.raw`(?:"?public"?\.)?"?workspaces"?`

function migrationsSince(): string[] {
    const files = readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql') && name > COLUMN_GRANTS_SINCE).sort()
    return files.map(file => readFileSync(join(MIGRATIONS, file), 'utf8'))
}

// The columns those migrations add to `workspaces` that a signed-in client cannot read.
function ungrantedColumns(migrations: string[]): string[] {
    const added: string[] = []
    const granted = new Set<string>()
    for (const migration of migrations) {
        const sql = migration.replace(/--.*$/gm, '')
        for (const statement of sql.matchAll(new RegExp(String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${WORKSPACES}\s+([^;]+);`, 'gi'))) {
            for (const column of statement[1].matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?/gi)) added.push(column[1])
        }
        for (const grant of sql.matchAll(new RegExp(String.raw`grant\s+select\s*\(([^)]+)\)\s+on\s+(?:table\s+)?${WORKSPACES}\s+to\s+[^;]*\bauthenticated\b`, 'gi'))) {
            for (const column of grant[1].split(',')) granted.add(column.trim().replace(/"/g, ''))
        }
    }
    return added.filter(column => !granted.has(column) && !HIDDEN_COLUMNS.has(column))
}

describe('the columns of workspaces a signed-in client reads', () => {
    it('start from the migration that grants them one by one', () => {
        expect(readdirSync(MIGRATIONS)).toContain(COLUMN_GRANTS_SINCE)
    })

    it('are each granted, or kept from the browser on purpose', () => {
        expect(ungrantedColumns(migrationsSince())).toEqual([])
    })

    it('catch a column added without its grant', () => {
        expect(ungrantedColumns(['alter table public.workspaces add column if not exists theme text, add column logo_url text;\ngrant select (logo_url) on table public.workspaces to anon, authenticated;'])).toEqual(['theme'])
        expect(ungrantedColumns(['alter table public.workspaces add column model_key_rotated_at timestamptz;'])).toEqual(['model_key_rotated_at'])
    })
})
