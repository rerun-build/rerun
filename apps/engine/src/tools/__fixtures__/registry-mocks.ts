import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// The data-dir and the modules buildTools reaches, mocked for the registry tests. A test file imports
// this first, so the mocks are in place before the registry loads.

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-registry-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_DESKTOP = 'on'
// Its tools only come with a linked computer, which this data-dir has none of: remote.test.ts covers them.
process.env.RERUN_REMOTE_COMPUTERS = 'off'

export const registryState = {
    connected: [] as string[],
    mcpTools: {} as Record<string, unknown>,
    mcpServer: 'linear',
    unreachable: [] as string[],
    schemaOnError: [] as boolean[],
    dbClosed: [] as string[],
    desktop: true,
    capture: true,
    hubAnswer: undefined as string | undefined,
    routines: true,
    triggers: true,
    credits: true,
    paidData: false,
    paidDataSoFar: false,
}

export function resetRegistryState() {
    registryState.connected.length = 0
    registryState.mcpTools = {}
    registryState.mcpServer = 'linear'
    registryState.unreachable.length = 0
    registryState.schemaOnError.length = 0
    registryState.dbClosed.length = 0
    registryState.desktop = true
    registryState.capture = true
    registryState.hubAnswer = undefined
    registryState.routines = true
    registryState.triggers = true
    registryState.credits = true
    registryState.paidData = false
    registryState.paidDataSoFar = false
}

// The fake pool hands back one server, `registryState.mcpServer`, holding the tools of
// `registryState.mcpTools` under the names the loop gives them.
vi.mock('../mcp-pool.js', () => ({
    pooledMcpServers: async (agent: { id: string }, onUnreachable?: (name: string) => void) => {
        registryState.connected.push(agent.id)
        for (const name of registryState.unreachable) onUnreachable?.(name)
        const prefix = `${registryState.mcpServer}_`
        return [{ agentId: agent.id, name: registryState.mcpServer, tools: Object.entries(registryState.mcpTools).map(([name, t]) => ({ name: name.slice(prefix.length), description: (t as { description?: string }).description, inputSchema: { type: 'object' } })), call: async () => ({ content: [] }) }]
    },
    pooledMcpToolSet: (servers: { name: string; tools: { name: string }[] }[], schemaOnError = false) => {
        registryState.schemaOnError.push(schemaOnError)
        return Object.fromEntries(Object.entries(registryState.mcpTools).filter(([name]) => servers.some(server => server.tools.some(t => `${server.name}_${t.name}` === name))))
    },
}))

vi.mock('../../db/agentDb.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../db/agentDb.js')>()),
    closeAgentDb: (id: string) => {
        registryState.dbClosed.push(id)
    },
}))

vi.mock('../../desktop/session.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../desktop/session.js')>()),
    desktopAvailable: () => registryState.desktop,
    computerAvailable: () => registryState.desktop && registryState.capture,
}))

vi.mock('../../runtime/hub.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../../runtime/hub.js')>()
    return { ...actual, callHub: (...args: Parameters<typeof actual.callHub>) => (registryState.hubAnswer === undefined ? actual.callHub(...args) : Promise.resolve(registryState.hubAnswer)) }
})

// The bot of the calls only runs on Linux: the list of tools is the same on every machine.
vi.mock('../../meetings/bot.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../meetings/bot.js')>()), meetingsRunHere: () => true }))

// What the organization of the machine left its client, as the hub told it.
vi.mock('../../brand/brand.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../brand/brand.js')>()),
    boxHasRoutines: () => registryState.routines,
    boxHasTriggers: () => registryState.triggers,
    boxHasCredits: () => registryState.credits,
}))

// As the engine reads it: the answer given without waiting is the last one, until the hub is asked again.
vi.mock('../../paid-data/price.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../paid-data/price.js')>()),
    paidDataOffered: async () => {
        registryState.paidDataSoFar = registryState.paidData
        return registryState.paidData
    },
    paidDataOfferedSoFar: () => registryState.paidDataSoFar,
}))
