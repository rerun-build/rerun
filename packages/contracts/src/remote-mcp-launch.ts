import { z } from 'zod'

// One launch of a stdio MCP server on a linked computer, as its owner says yes to it: this executable,
// these arguments in this order, these variables. Built by the engine from the server as it was
// declared, before any secret is resolved: an argument that reads `${VAR}` stays written that way, and
// a variable that comes from the Vault is named without its value, so neither the card nor the kept
// yes ever holds a secret.
export const mcpLaunchVariableSchema = z.discriminatedUnion('fromVault', [
    z.object({ name: z.string().min(1).max(256), fromVault: z.literal(true) }),
    z.object({ name: z.string().min(1).max(256), fromVault: z.literal(false), value: z.string().max(4096) }),
])
export type McpLaunchVariable = z.infer<typeof mcpLaunchVariableSchema>

export const mcpLaunchSchema = z.object({
    server: z.string().min(1).max(200),
    executable: z.string().min(1).max(4096),
    args: z.array(z.string().max(4096)).max(100),
    env: z.array(mcpLaunchVariableSchema).max(100),
})
export type McpLaunch = z.infer<typeof mcpLaunchSchema>

const variableKey = (variable: McpLaunchVariable) => (variable.fromVault ? `${variable.name}\0vault` : `${variable.name}\0=${variable.value}`)

// The same launch: the same executable, the same arguments in the same order, the same variables
// (by name, with the same value when it is not a secret). The server's name is only its label.
export function sameMcpLaunch(a: Omit<McpLaunch, 'server'>, b: Omit<McpLaunch, 'server'>): boolean {
    if (a.executable !== b.executable || a.args.length !== b.args.length || a.env.length !== b.env.length) return false
    if (a.args.some((arg, index) => arg !== b.args[index])) return false
    const keys = new Set(a.env.map(variableKey))
    return b.env.every(variable => keys.has(variableKey(variable)))
}
