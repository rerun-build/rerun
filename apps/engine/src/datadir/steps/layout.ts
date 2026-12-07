import { resolve } from 'node:path'

// Frozen: where the steps found and wrote each file, see `steps/io.ts`.

export const isPathSegment = (value: string): boolean => !!value && value !== '.' && value !== '..' && !/[/\\\0]/.test(value)

function pathSegment(value: string, what: string): string {
    if (!isPathSegment(value)) throw new Error(`Invalid ${what}: ${JSON.stringify(value)}`)
    return value
}

export const agentsDir = (root: string) => resolve(root, 'agents')

export const agentDir = (root: string, id: string) => resolve(agentsDir(root), pathSegment(id, 'agent id'))

export const configPath = (root: string, id: string) => resolve(agentDir(root, id), 'config.json')

export const agentEnvPath = (root: string, id: string) => resolve(agentDir(root, id), '.env')

export const workspaceDir = (root: string, id: string) => resolve(agentDir(root, id), 'workspace')

export const skillDir = (root: string, id: string, slug: string) => resolve(agentDir(root, id), 'skills', pathSegment(slug, 'skill slug'))

export const mcpDir = (root: string, id: string) => resolve(agentDir(root, id), 'mcp')

export const mcpTokenPath = (root: string, id: string, name: string) => resolve(mcpDir(root, id), `${pathSegment(name, 'MCP server name')}.json`)

export const connectionsDir = (root: string) => resolve(root, 'connections')

export const connectionDir = (root: string, id: string) => resolve(connectionsDir(root), pathSegment(id, 'connection id'))

export const connectionConfigPath = (root: string, id: string) => resolve(connectionDir(root, id), 'connection.json')

export const connectionEnvPath = (root: string, id: string) => resolve(connectionDir(root, id), '.env')

export const vaultDir = (root: string) => resolve(root, 'vault')

export const vaultItemDir = (root: string, id: string) => resolve(vaultDir(root), pathSegment(id, 'vault item id'))

export const vaultItemPath = (root: string, id: string) => resolve(vaultItemDir(root, id), 'item.json')

export const vaultItemEnvPath = (root: string, id: string) => resolve(vaultItemDir(root, id), '.env')

export const vaultTokensDir = (root: string, id: string) => resolve(vaultItemDir(root, id), 'tokens')

export const vaultTokenPath = (root: string, id: string, server: string) => resolve(vaultTokensDir(root, id), `${pathSegment(server, 'MCP server name')}.json`)
