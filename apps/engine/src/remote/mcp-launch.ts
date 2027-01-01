import { MCP_PLACEHOLDER, mcpLaunchSchema, mcpPlaceholderNames, sameMcpLaunch, type McpLaunch, type McpLaunchVariable, type RemoteComputerView } from '@rerun/contracts'
import { remoteComputersEnabled } from '../config/env.js'
import type { AgentConfig } from '../agents/types.js'
import { runToolsConfig } from '../tools/read-only.js'
import { findVaultItem } from '../vault/store.js'
import type { AgentMcpServer } from '../vault/runtime.js'
import { shellQuote } from '../lib/command-shell.js'
import { refusedCommand } from './command-policy.js'
import { commandVerdict, coworkerView } from './policy.js'

// A word a POSIX shell reads back as it is, for the policy that reads the command line.
const shellWord = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : shellQuote(word))

export function remoteCommandLine(server: { command: string; args: string[] }): string {
    return [server.command, ...server.args].map(shellWord).join(' ')
}

// Where a server on a linked computer reads a secret as a file, which only this machine can write:
// named by where it sits, never by its value, since the rest of that value may hold a secret resolved.
export function secretReadAsFile(server: { args: string[]; env: Record<string, string> }): string | null {
    const asFile = (value: string) => value.includes('${file:')
    if (server.args.some(asFile)) return 'one of its arguments'
    return Object.entries(server.env).find(([, value]) => asFile(value))?.[0] ?? null
}

// The launch of a stdio server as it was declared, before `prepareMcpServer` resolves a secret: what a
// person says yes to on the card and what the computer keeps. A variable of the server's Vault item,
// or one that reads a `${VAR}`, is named without its value; an argument that reads one stays written
// `${VAR}`. The command line itself goes to the computer resolved, as before.
export function declaredMcpLaunch(server: AgentMcpServer): McpLaunch | null {
    if (!server.command) return null
    const itemKeys = server.vaultItemId ? Object.keys(findVaultItem(server.vaultItemId)?.env ?? {}) : []
    const fromItem: McpLaunchVariable[] = itemKeys.filter(name => !(name in server.env)).map(name => ({ name, fromVault: true }))
    const declared = Object.entries(server.env).map(([name, value]): McpLaunchVariable => (mcpPlaceholderNames(value).length > 0 ? { name, fromVault: true } : { name, fromVault: false, value }))
    return { server: server.name, executable: server.command, args: [...server.args], env: [...fromItem, ...declared] }
}

// Why no yes can keep this launch: a program read from a variable is not an exact path, and a launch
// past what a card holds could not be shown as it is.
export function unkeepableMcpLaunch(launch: McpLaunch): 'variable' | 'size' | null {
    if (mcpPlaceholderNames(launch.executable).length > 0) return 'variable'
    return mcpLaunchSchema.safeParse(launch).success ? null : 'size'
}

export const mcpLaunchKept = (view: Pick<RemoteComputerView, 'settings'>, launch: McpLaunch): boolean => !unkeepableMcpLaunch(launch) && view.settings.mcpLaunches.some(kept => sameMcpLaunch(kept, launch))

// Only the computer's approval holds the server back, and a yes to its exact launch on a card would
// let it start: the computer is there, takes work without anyone in a chat, would run the command at
// all, neither its mode nor a launch it kept lets it through yet, and a card could keep it. `view` is
// the computer as every coworker shares it (`coworkerView(view, null)`).
export function mcpLaunchWaitsForYes(view: RemoteComputerView, command: string, launch: McpLaunch | null): boolean {
    if (!launch || unkeepableMcpLaunch(launch) || !view.online || view.paused || !view.settings.unattended || refusedCommand(command, view)) return false
    return !commandVerdict(view, command).allowed && !mcpLaunchKept(view, launch)
}

export const mcpLaunchWaitsNote = (handle: string, server: string): string =>
    `#${handle} asks before starting ${server}: its owner says yes to this exact launch on a card in the chat of a coworker that needs its tools.`

// Whether a server of a coworker, on its computer, waits for its owner's yes: read from the declared
// server, where a secret it reads stands as a plain word, so the policy reads the programs it starts.
export function mcpServerWaitsForYes(view: RemoteComputerView, server: AgentMcpServer): boolean {
    const launch = declaredMcpLaunch(server)
    if (!launch) return false
    const plain = (value: string) => value.replace(MCP_PLACEHOLDER, 'secret')
    return mcpLaunchWaitsForYes(coworkerView(view, null), remoteCommandLine({ command: plain(launch.executable), args: launch.args.map(plain) }), launch)
}

// What a coworker does about a server that waits for that yes: raise the card, when it reaches the
// linked computers (read-only turns them off); otherwise the yes comes from elsewhere.
export const reachesLinkedComputers = (config: AgentConfig): boolean => runToolsConfig(config).tools.remoteComputers && remoteComputersEnabled()

export function askForMcpLaunch(config: AgentConfig, handle: string, server: string): string {
    if (reachesLinkedComputers(config)) return `When you need its tools, call request_computer_access with computer "#${handle}", mcp "${server}" and a short reason, then end your turn; its tools come once they approve`
    return `You cannot ask for it yourself: a coworker that reaches the linked computers asks for it, or Full access on #${handle} lets it start. Tell the user if they need its tools`
}
