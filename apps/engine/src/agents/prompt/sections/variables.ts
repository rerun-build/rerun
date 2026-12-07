import { agentVariables } from '../../process-env.js'
import type { LoadedAgent } from '../../types.js'
import { attachedVaultItems } from '../../../vault/runtime.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// A key the user put in the Vault reached the shell, but nothing named it, so the coworker asked for
// it again with request_secret (RER-331). Names only: a value never enters the prompt. `RERUN_` is
// the engine's own namespace, the one `GET /agents/:id/keys` reports apart.
//
// A server the coworker registers resolves its ${VAR}s from its own `.env` only (`agentMcpSpawn`,
// `prepareMcpServer`), so a Vault variable is offered for the shell and never for such a server.
function variablesNote(agent: LoadedAgent): string {
    const vaultEntryOf = new Map(attachedVaultItems(agent).flatMap(item => Object.keys(item.env).map(name => [name, item.config.name] as const)))
    const variables = Object.entries(agentVariables(agent))
        .filter(([name]) => vaultEntryOf.has(name) || !name.startsWith('RERUN_'))
        .sort(([a], [b]) => a.localeCompare(b))
    if (variables.length === 0) return ''
    const lines = variables.map(([name, value]) => {
        const entry = vaultEntryOf.get(name)
        return `- ${name} (${entry ? `from the workspace's Vault: ${entry}` : 'yours'}${value ? '' : ', still empty'})`
    })
    return `These environment variables are set in every process you start (shell_exec, your scripts). You see their names, never their values. Only those marked yours can also be referenced as \${NAME} in an MCP server you register: such a server never reads the Vault, so for one that needs a key from the Vault, ask the user to add that server to the Vault with its key. A key here is a way to reach its service even when an app or an MCP server of the same name is not connected: when the user asks whether you can use a service, answer from this list too. Before you ask the user for a key, look here: when one of them is for that service, use it. A variable marked still empty holds no value yet: it is a key you still have to ask for.\n${lines.join('\n')}`
}

export const variablesSection: PromptSection = ({ agent }) => section('variables', variablesNote(agent))
