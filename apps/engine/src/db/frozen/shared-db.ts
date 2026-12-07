import type { Client } from '@libsql/client'

// The steps of the shared.db ladder, frozen as they shipped: same rule as `frozen/system-db.ts`.

export async function baseline(client: Client): Promise<void> {
    await client.execute('CREATE TABLE IF NOT EXISTS _rerun_shared_tables (table_name TEXT PRIMARY KEY, created_by TEXT NOT NULL, created_at TEXT NOT NULL)')
}
