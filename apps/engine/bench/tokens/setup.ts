// Puts a coworker in the state a scenario starts from: its config, skills, memories, tables and files.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { agentDir, makeAgent } from './engine.js'
import { fakeServer, type McpCall } from './mcp-fixture.js'
import type { Setup } from './scenarios.js'

const { getAgent } = await import('../../src/agents/registry.js')
const { writeMemory } = await import('../../src/memory/store.js')
const { writeSkill } = await import('../../src/skills/loader.js')
const { getAgentDb } = await import('../../src/db/agentDb.js')

// CONTROL=1: the scenario runs with its `control` setup, where its checks must fail.
export const CONTROL = process.env.CONTROL === '1'

export const workspaceOf = (agentId: string): string => resolve(agentDir(agentId), 'workspace')

export async function writeWorkspaceFiles(agentId: string, files: Record<string, string> = {}): Promise<void> {
    for (const [path, content] of Object.entries(files)) {
        const file = resolve(workspaceOf(agentId), path)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, content, { mode: content.startsWith('#!') ? 0o755 : 0o644 })
    }
}

export async function addMemories(agentId: string, memories: string[] = []): Promise<void> {
    if (memories.length === 0) return
    const agent = await getAgent(agentId)
    for (const memory of memories) await writeMemory(agent, memory)
}

// Returns the calls the scenario's own MCP servers received so far.
export async function setUpAgent(agentId: string, pin: Record<string, unknown>, soul: string, base: Setup = {}, control?: Setup): Promise<() => McpCall[]> {
    if (CONTROL && !control) throw new Error('this scenario has no control')
    const setup: Setup = CONTROL ? { ...base, ...control } : base
    const servers = (setup.servers ?? []).map(fakeServer)
    const mcpServers = [...(setup.mcpServers ?? []), ...servers.map(server => server.config)]
    await makeAgent(
        agentId,
        { ...pin, ...(mcpServers.length ? { mcpServers } : {}), ...(setup.tools ? { tools: setup.tools } : {}) },
        soul,
    )
    for (const skill of setup.skills ?? []) await writeSkill(agentId, skill.name, skill.description, skill.body)
    await addMemories(agentId, setup.memories)
    if (setup.sql?.length) {
        const db = await getAgentDb(agentId)
        for (const statement of setup.sql) await db.execute(statement)
    }
    await writeWorkspaceFiles(agentId, setup.files)
    return () => servers.flatMap(server => server.calls())
}
