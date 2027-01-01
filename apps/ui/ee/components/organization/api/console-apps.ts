// What runs the console from outside: an AI app that signs in, or the agency's own code.
export const CONSOLE_APPS = ['claude', 'chatgpt', 't3code', 'openclaw', 'hermes', 'code'] as const

export type ConsoleApp = (typeof CONSOLE_APPS)[number]

export type SignInApp = Exclude<ConsoleApp, 'code'>

export const APP_NAMES: Record<SignInApp, string> = { claude: 'Claude', chatgpt: 'ChatGPT', t3code: 'T3 Code', openclaw: 'OpenClaw', hermes: 'Hermes' }

const CLIENT_NAMES: [RegExp, SignInApp][] = [
    [/claude/i, 'claude'],
    [/chatgpt|openai/i, 'chatgpt'],
    [/\bt3\b|t3 ?code/i, 't3code'],
    [/openclaw/i, 'openclaw'],
    [/hermes/i, 'hermes'],
]

// The app behind the name an MCP client gives itself, for its mark.
export const appOfClient = (clientName: string | null): SignInApp | null => (clientName ? (CLIENT_NAMES.find(([name]) => name.test(clientName))?.[1] ?? null) : null)

// What OpenClaw and Hermes are told in a terminal: they sign in by themselves, without a key.
export const agentCommands = (app: 'openclaw' | 'hermes', mcpUrl: string, serverName: string): string[] =>
    app === 'openclaw' ? [`openclaw mcp add ${serverName} --url ${mcpUrl} --transport streamable-http --auth oauth --no-probe`, `openclaw mcp login ${serverName}`] : [`hermes mcp add ${serverName} --url ${mcpUrl} --auth oauth`]
