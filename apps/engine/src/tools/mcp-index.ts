import { mcpToolNameFor, resolveTransport } from './mcp.js'
import { MCP_CALL_TOOL, MCP_SEARCH_TOOL, mcpServerToolCounts, type McpCatalogEntry } from './mcp-search.js'
import { serverCarriesCredential, tokenSlotFor } from './mcp-auth.js'
import { connectorServerStates, type ConnectorServerState } from '../services/registry.js'
import type { Provider } from '@rerun/contracts'
import type { LoadedAgent } from '../agents/types.js'
import { listComputerViews } from '../remote/registry.js'
import { providerRuntime } from '../agents/provider-registry.js'
import { TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, cliSearchNamedAlone } from './tool-search.js'
import { askForMcpLaunch, mcpServerWaitsForYes } from '../remote/mcp-launch.js'
import { agentMcpServers, vaultServerSignedOut, vaultServerStates, vaultSignInStep, type AgentMcpServer } from '../vault/runtime.js'

// Names the app behind a server, and which of its accounts when the agent holds several or the
// account has a label, so the model can pick the right server for "the support inbox".
export function describeConnectorState(state: ConnectorServerState, states: Map<string, ConnectorServerState>): string {
    const parts = [`app "${state.slug}"`]
    if (state.label) parts.push(`account ${state.label}`)
    if (state.isDefault && hasOtherInstances(state, states)) parts.push('default account')
    return parts.join(', ')
}

function hasOtherInstances(state: ConnectorServerState, states: Map<string, ConnectorServerState>): boolean {
    for (const other of states.values()) if (other.slug === state.slug && other.key !== state.key) return true
    return false
}

// A catalog app's server reaches the hub with request headers whether or not the user connected
// the account behind it, so for those the registry status is the only truthful answer.
function connectorAuth(state: ConnectorServerState, states: Map<string, ConnectorServerState>, silent: boolean): string {
    const app = describeConnectorState(state, states)
    if (state.status === 'needs_auth') return `not connected yet (${app})`
    if (state.status === 'needs_config') return `not set up yet (${app})`
    if (silent) return `${MCP_LEFT_OUT_NOTE} (${app})`
    return `connected (${app})`
}

// The Vault's servers and states are layered over the coworker's own: an item wins over the copy of
// a connector a migration left in the coworker's folder.
export async function agentConnectorStates(agent: Pick<LoadedAgent, 'id' | 'config' | 'hubAgentId'>): Promise<Map<string, ConnectorServerState>> {
    return new Map([...(await connectorServerStates(agent.id)), ...vaultServerStates(agent)])
}

// How a server gets signed in again. The server of a catalog app (`state`) from its setup card; most
// others only through the browser, which the Connect card of request_mcp_sign_in runs, for a custom server
// of the Vault too, and an agent without that tool sends the user to the panel that
// has the same button.
export function mcpSignInStep(agent: Pick<LoadedAgent, 'id' | 'config' | 'hubAgentId'>, server: AgentMcpServer, state?: ConnectorServerState): string {
    if (server.vaultItemId) return vaultSignInStep(server.name, agent)
    if (state) return catalogConnectStep(agent, state.slug)
    const { enabled, allowToolInstall } = agent.config.selfImprovement
    return enabled && allowToolInstall ? 'call request_mcp_sign_in with its name and end your turn' : 'ask the user to connect it from the Apps panel of this coworker'
}

// A catalog app is connected from its setup card, the one suggest_service sends, or from the Apps panel.
export function catalogConnectStep(agent: Pick<LoadedAgent, 'config'>, slug?: string): string {
    if (!agent.config.tools.suggestService) return 'ask the user to connect it from the Apps panel of this coworker'
    return `call suggest_service with ${slug ? `slug "${slug}"` : 'its app slug'} and end your turn`
}

// The sign-in card of request_mcp_sign_in only knows the custom servers: for the server of a
// catalog app its Connect could never be clicked (RER-1206).
export async function catalogAppSignInNote(agent: Pick<LoadedAgent, 'id' | 'config' | 'hubAgentId'>, name: string): Promise<string | null> {
    const state = (await agentConnectorStates(agent)).get(name)
    return state ? `"${name}" is the server of the catalog app "${state.slug}": the sign-in card cannot connect it, so ${catalogConnectStep(agent, state.slug)}.` : null
}

// Never the dial's own error: it can carry the server's address and the keys in it (RER-1627).
export const MCP_LEFT_OUT_NOTE = 'did not answer when this run started, so its tools may be missing from this run; it is dialed again on the next run, tell the user if the task needs a tool you cannot find'

// `heldBack` is the catalog of a run that does not send its MCP tools to the model: it is told how
// many each server holds, and how to find and run them.
export async function buildMcpIndex(agent: LoadedAgent, provider?: Provider, heldBack?: McpCatalogEntry[], unreachable: string[] = []): Promise<string> {
    const servers = agentMcpServers(agent)
    if (servers.length === 0) return ''
    const states = await agentConnectorStates(agent)
    const toolCounts = heldBack ? mcpServerToolCounts(heldBack) : null
    const computers = servers.some(server => server.runsOn) ? await listComputerViews() : []
    const commandWhere = (server: AgentMcpServer) => {
        if (!server.runsOn) return 'local command'
        const computer = computers.find(candidate => candidate.id === server.runsOn)
        if (!computer) return 'command on a computer no longer linked to this workspace'
        const where = `command on the linked computer #${computer.handle}`
        if (!computer.online) return `${where}, offline for now`
        if (mcpServerWaitsForYes(computer, server)) return `${where}, not started: the user says yes to its exact launch first. ${askForMcpLaunch(agent.config, computer.handle, server.name)}`
        return where
    }
    const lines = await Promise.all(
        servers.map(async server => {
            const transport = resolveTransport(server)
            const state = states.get(server.name)
            const signInStep = mcpSignInStep(agent, server, state)
            let auth = transport === 'stdio' ? commandWhere(server) : serverCarriesCredential(server) ? 'authenticated with a key in its url' : `not signed in — if its tools answer that sign-in is required, ${signInStep}`
            const silent = unreachable.includes(server.name)
            if (state) auth = connectorAuth(state, states, silent)
            else if (server.vaultItemId && vaultServerSignedOut(server.name, agent)) auth = `not signed in yet — ${signInStep}; every call to its tools fails until then`
            else if (silent) auth = MCP_LEFT_OUT_NOTE
            else if (Object.keys(server.headers).length > 0) auth = 'authenticated via request headers'
            else if (await tokenSlotFor(agent.id, server).load().catch(() => null)) auth = 'authenticated (OAuth)'
            return `- ${server.name} (${transport}): ${auth}${toolCounts ? `, ${toolCounts.get(server.name) ?? 0} tools` : ''}`
        }),
    )
    const pending = servers.some(server => {
        const status = states.get(server.name)?.status
        return status !== undefined && status !== 'active'
    })
    const pendingNote = pending
        ? ` A server marked "not connected yet" or "not set up yet" belongs to an app the user has not connected: its tools are listed but every call fails, so do not call them and never tell the user that app is connected; when the next step needs it, ${catalogConnectStep(agent)}.`
        : ''
    const toolName = `\`${mcpToolNameFor(provider, '<name>', '<tool>')}\``
    const cliSearch = provider ? providerRuntime(provider).mcpToolSearch : undefined
    const reaching = heldBack
        ? `Their tools are named ${toolName} and are not in your tool list: call ${MCP_SEARCH_TOOL} with a few words of what you need and the server's name to find their names, then with the exact names of the ones you will run to get their input schemas, then run one with ${MCP_CALL_TOOL}. A schema you already got in this conversation still holds: search again only for a tool whose schema is no longer in it.`
        : cliSearch
          ? `Their tools are named ${toolName} and wait behind ${cliSearch}. ${cliSearchNamedAlone(cliSearch)} Load the ones you need with it ("select:mcp__<name>__<tool>", several names at once, or a few words), then call them directly. ${TOOL_SEARCH_TOOL} and ${TOOL_CALL_TOOL} never reach them.`
          : `Their tools are loaded as ${toolName}.`
    return `These MCP servers are already configured. ${reaching} For a server marked connected or authenticated, do NOT claim you lack credentials or session info; just call the tools.${pendingNote} Check live status with mcp_status.\n\n${lines.join('\n')}`
}
