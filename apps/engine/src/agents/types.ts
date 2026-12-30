import type { AgentConfig, AgentSetup, ForemanBrief, PromptCacheTtl, Provider } from '@rerun/contracts'
import type { RunModel } from './availability.js'

export { mcpServerSchema, agentConfigSchema, verbositySchema, MCP_SERVER_NAME_RE } from '@rerun/contracts'
export type { McpServer, AgentConfig, AgentSetup } from '@rerun/contracts'

export type AgentKeepOff = Pick<AgentSetup, 'keepSchedulesOff' | 'keepTriggersOff'>

// The MCP server the CLI providers expose Rerun's builtin tools under. A custom server
// registered under the same name would shadow it, so the provider drops it: the agent then shows
// the server in its config and holds none of its tools.
export const BRIDGE_SERVER_NAME = 'rerun'

// The bridged server carries Rerun's own tools, so a `tools/call` is a shell command or a whole
// agent run, not an RPC. The CLIs default to a 300s tool timeout (Kimi Code to 60 s), which abandons
// work the engine finishes fine and leaves the caller with no way to recover the result.
export const BRIDGE_TOOL_TIMEOUT_SEC = 3600

// Providers that delegate the whole agentic loop to a local CLI: they run their own tools, so
// Rerun's tools reach them bridged as an MCP server rather than through the AI SDK `tools` param.
export const CLI_PROVIDERS = new Set<Provider>(['claude', 'codex', 'antigravity', 'kimi'])

// Without its tool search the CLI puts every tool of every MCP server of the coworker in every call:
// 400K to 560K tokens a call for coworkers with a few services of the Vault (RER-851, 08/12/2026).
// With it they wait, named, until the model looks one up. The APIs do the same with `mcp_search`.
export const CLAUDE_TOOL_SEARCH = 'ToolSearch'

// Antigravity's own `read_file`, its permission granted by the engine, reads whatever the engine's
// user can, past the root of the fs tools and the block an outside text is wrapped in. Only a run that
// already has the shell, and with it the whole machine, keeps it; the others see a picture through
// vision_analyze.
export function keepsAgyFileReader(config: Pick<AgentConfig, 'tools' | 'readOnly'>, readOnly: boolean): boolean {
    return config.tools.shell && !readOnly && !config.readOnly
}

// Whether a picture a tool returns reaches the run's model: Antigravity sets it aside in a file that
// only its `read_file` opens.
export function opensToolImages(provider: Provider, config: Pick<AgentConfig, 'tools' | 'readOnly'>, readOnly: boolean): boolean {
    return provider !== 'antigravity' || keepsAgyFileReader(config, readOnly)
}

export type LoadedAgent = {
    id: string
    config: AgentConfig
    soul: string
    install: string
    // Agent-scoped secrets only: MCP server credentials, shell variables, connector keys. The
    // provider credentials moved to the box connection.
    env: Record<string, string>
    // What this agent runs when a run names nothing: its own pin, or the box default when
    // `config.model` is null. Refreshed by `clearAgentCache`, which every connection edit and every
    // box-default write triggers. Read this rather than `config.provider` / `config.model`, which
    // are the setting and may say nothing at all.
    resolved: RunModel
    // The foreman's instructions and tools for this one run, handed over by the hub with the chat
    // request. Never on disk, and absent on every other agent.
    brief?: ForemanBrief
    // Signed by the hub for the person behind this run, handed back on its calls to the hub so it acts
    // as them. Set per run, never on disk.
    hubToken?: string
    // The person this run works for, named on its calls to the hub when it has no such token. Set per run,
    // never on disk.
    personId?: string
    // The coworker the hub knows this agent as, when it is not itself: a delegate exists only on
    // the engine, so it calls the hub's apps as the coworker that spawned it. Set at runtime, never
    // read from the config, which the agent can edit.
    hubAgentId?: string
    // Who started the run this view of the agent serves: a person in the chat (`interactive`) or
    // anything else (`background`). Its processes land in the matching cgroup. Set per run, never on disk.
    runClass?: RunClass
    // The conversation of that run: a command it leaves running is told about there once a restart stops it.
    runSessionId?: string
    // The life of the prompt cache this run writes: five minutes for a run nobody waits on
    // (`cachesBriefly`), the hour otherwise. Set per run, never on disk.
    promptCacheTtl?: PromptCacheTtl
}

export type RunClass = 'interactive' | 'background'
