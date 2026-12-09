import { resolve } from 'node:path'
import { createClient, type Client } from '@libsql/client'

// The test sets RERUN_DATA_DIR to a fresh temporary folder before it imports the engine.
export function freshFile(name: string): Client {
    return createClient({ url: `file:${resolve(process.env.RERUN_DATA_DIR!, `${name}.db`)}` })
}

export function vectorLiteral(axis: number): string {
    return `[${Array.from({ length: 1536 }, (_, i) => (i === axis ? 1 : 0)).join(',')}]`
}

export async function vectorIndexes(client: Client): Promise<string[]> {
    return (await client.execute("SELECT name FROM sqlite_master WHERE name LIKE '%_vec_idx%' ORDER BY name")).rows.map(r => String(r.name))
}

export async function columns(client: Client, table: string): Promise<string[]> {
    return (await client.execute(`PRAGMA table_info('${table}')`)).rows.map(r => String(r.name))
}
