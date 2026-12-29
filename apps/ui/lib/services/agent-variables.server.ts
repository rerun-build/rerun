import 'server-only'

import { getAgent, getAgentKeys } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { agentVariableUsage, type AgentVariableItem } from '@/lib/services/agent-variables'
import { readRegistry } from '@/lib/services/registry'

// The names of a coworker's own variables, each with the apps and servers that read it. Never a value.
export async function readAgentVariables(conn: EngineConnection, engineAgentId: string): Promise<AgentVariableItem[]> {
    const [{ keys }, detail, registry] = await Promise.all([getAgentKeys(conn, engineAgentId), getAgent(conn, engineAgentId), readRegistry(conn, engineAgentId)])
    return agentVariableUsage(keys, detail.config.mcpServers, registry)
}
