import type { Provider } from '@rerun/contracts'
import { refreshClaudePlanLimitsAfterRun } from '../connections/claude-plan-limits.js'
import { claudeTokenOutlived } from '../connections/claude-token.js'
import { syncCodexAuth } from '../connections/codex-auth.js'
import { syncAgyAuth } from '../connections/agy-auth.js'
import { syncKimiAuth } from '../connections/kimi-auth.js'
import type { LoadedConnection } from '../connections/types.js'
import { grokWebSearchRefused } from './grok-search.js'
import { CLAUDE_TOOL_SEARCH, CLI_PROVIDERS } from './types.js'

// How a run reaches the MCP servers of the coworker through the engine's connections, whose relay
// cuts and saves a long result: Claude takes the relay in process, Codex, Antigravity and Kimi Code over loopback HTTP. The
// providers of Rerun's own loop call the servers through the tools and need no relay.
type McpRelay = 'none' | 'in-process' | 'loopback-http'

// What a run does differently on each provider. A provider with no entry of its own runs in Rerun's
// own loop on an API key, and takes the defaults.
type ProviderRuntime = {
    // A local CLI runs the whole agentic loop: Rerun's tools reach it bridged, its turn is one step.
    cli: boolean
    mcpRelay: McpRelay
    // Codex keeps a thread on disk the next message of the conversation resumes, Antigravity and Kimi Code a session.
    keepsThread: boolean
    // The CLI searches the web with a tool of its own, paid by the subscription: Rerun's web_search is
    // not offered. Antigravity's is closed with the rest of its tools.
    ownWebSearch: boolean
    // Its own search, given out account by account, was refused this one: Rerun's is offered after all.
    ownWebSearchRefused?: (connection: LoadedConnection | null) => boolean
    // The CLI's own tool that loads the MCP tools it holds back, out of reach of tool_search and tool_call.
    mcpToolSearch?: string
    // The keyless Rerun connection, billed on the workspace's Rerun credit.
    billsRerunCredit: boolean
    // A server its owner runs at an address of their own, which may well be out of reach.
    ownEndpoint: boolean
    // The account's answer to a real request outranks the list of models it gave.
    refusesUnlistedModels: boolean
    // A model that reads its tools as text (Microsoft 365 Copilot) keeps these families in its list and
    // finds every other one with tool_search, its MCP tools with mcp_search: measured, past about 22 tools
    // listed it starts saying a tool is unavailable. Absent, every family is listed as usual.
    keptFamilies?: ReadonlySet<string>
    // Run once the CLI process is gone: Codex only writes its rotated token to auth.json on exit.
    syncAuthAfterExit?: (connection: LoadedConnection | null) => Promise<void>
    // A 401 on a sign-in the engine renewed under the run only interrupted it.
    signInOutlived?: (connection: LoadedConnection | null, spawnToken: string | undefined) => boolean
    // Absent, the plan limits are read again through the provider's reader, if it has one.
    refreshPlanLimitsAfterRun?: (connection: LoadedConnection | null, runStartedAt: number) => void
}

const API_KEY_RUNTIME: Omit<ProviderRuntime, 'cli'> = {
    mcpRelay: 'none',
    keepsThread: false,
    ownWebSearch: false,
    billsRerunCredit: false,
    ownEndpoint: false,
    refusesUnlistedModels: false,
}

const OWN_RUNTIMES: Partial<Record<Provider, Partial<ProviderRuntime>>> = {
    claude: {
        mcpRelay: 'in-process',
        ownWebSearch: true,
        mcpToolSearch: CLAUDE_TOOL_SEARCH,
        signInOutlived: (connection, spawnToken) => claudeTokenOutlived(connection, spawnToken),
        refreshPlanLimitsAfterRun: (connection, runStartedAt) => refreshClaudePlanLimitsAfterRun(connection, runStartedAt),
    },
    codex: {
        mcpRelay: 'loopback-http',
        keepsThread: true,
        ownWebSearch: true,
        refusesUnlistedModels: true,
        syncAuthAfterExit: connection => syncCodexAuth(connection),
    },
    // Its run asks the proxy for xAI's own web and X search (`grokSearchFetch`).
    grok: { ownWebSearch: true, ownWebSearchRefused: connection => !!connection && grokWebSearchRefused(connection.id), refusesUnlistedModels: true },
    antigravity: {
        mcpRelay: 'loopback-http',
        keepsThread: true,
        refusesUnlistedModels: true,
        syncAuthAfterExit: connection => syncAgyAuth(connection),
    },
    // Kimi Code turns its refresh token at every refresh: the connection keeps the latest.
    kimi: {
        mcpRelay: 'loopback-http',
        keepsThread: true,
        refusesUnlistedModels: true,
        syncAuthAfterExit: connection => syncKimiAuth(connection),
    },
    // `vision` stays listed: behind tool_search, Copilot said an image held nothing without asking for it.
    microsoft: { refusesUnlistedModels: true, keptFamilies: new Set(['filesystem', 'web', 'memory', 'skills', 'askUser', 'vision']) },
    rerun: { billsRerunCredit: true },
    custom: { ownEndpoint: true },
}

export function providerRuntime(provider: Provider): ProviderRuntime {
    return { ...API_KEY_RUNTIME, cli: CLI_PROVIDERS.has(provider), ...OWN_RUNTIMES[provider] }
}
