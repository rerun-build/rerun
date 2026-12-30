import { nowIso } from '../../lib/ids.js'
import { getSystemDb } from '../systemDb.js'

type KnownMcpTools = { addressHash: string; toolsJson: string }

export async function readKnownMcpTools(agentId: string, server: string): Promise<KnownMcpTools | null> {
    const { client } = await getSystemDb(agentId)
    const row = (await client.execute({ sql: 'SELECT address_hash, tools_json FROM mcp_tools WHERE server = ?', args: [server] })).rows[0]
    return row ? { addressHash: String(row.address_hash), toolsJson: String(row.tools_json) } : null
}

// Listed again at every run, a list hardly ever changes: the row is only written when it did.
export async function saveKnownMcpTools(agentId: string, server: string, { addressHash, toolsJson }: KnownMcpTools): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({
        sql: `INSERT INTO mcp_tools (server, address_hash, tools_json, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(server) DO UPDATE SET address_hash = excluded.address_hash, tools_json = excluded.tools_json, updated_at = excluded.updated_at
              WHERE address_hash <> excluded.address_hash OR tools_json <> excluded.tools_json`,
        args: [server, addressHash, toolsJson, nowIso()],
    })
}
