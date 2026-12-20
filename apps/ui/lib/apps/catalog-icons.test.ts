import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_INFO } from './catalog'

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations')

function migrationsSql(): string[] {
    return readdirSync(MIGRATIONS)
        .filter(name => name.endsWith('.sql'))
        .sort()
        .map(name => readFileSync(join(MIGRATIONS, name), 'utf8').replace(/--.*$/gm, ''))
}

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// A paid app's catalogue row is written by a migration, never by the admin icon route that gives every
// other row its logo: one inserted without an icon is drawn with its category's glyph everywhere.
function givesAnIcon(sql: string, slug: string): boolean {
    const quoted = `'${escaped(slug)}'`
    const inserts = [...sql.matchAll(/insert\s+into\s+(?:public\.)?services\s*\(([^)]*)\)([\s\S]*?);/gi)]
    if (inserts.some(([, columns, body]) => /\bicon\b/i.test(columns) && new RegExp(quoted).test(body))) return true
    return new RegExp(`update\\s+(?:public\\.)?services\\s+set\\s+icon\\s*=(?!\\s*null\\b)[^;]*?where\\s+slug\\s*=\\s*${quoted}`, 'i').test(sql)
}

describe('paid app catalogue rows', () => {
    const migrations = migrationsSql()

    it.each(Object.values(APP_INFO).map(info => [info.serviceSlug]))('%s gets an icon from a migration', slug => {
        expect(migrations.some(sql => givesAnIcon(sql, slug)), `${slug} has no icon: every surface but AppIcon draws a generic glyph`).toBe(true)
    })
})
