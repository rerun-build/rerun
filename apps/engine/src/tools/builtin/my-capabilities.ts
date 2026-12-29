import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { agentToolCatalog, familyName } from '../catalog.js'
import { runToolsConfig } from '../read-only.js'
import type { AgentConfig } from '../../agents/types.js'
import type { RunContext } from '../../runtime/context.js'

const yesNo = (value: boolean): string => (value ? 'yes' : 'no')

function describeCapabilities(config: AgentConfig): string {
    const held = runToolsConfig(config)
    const lines = agentToolCatalog(config).map(({ family, enabled }) => {
        const name = familyName(family)
        if (!enabled) return `- ${name}: off`
        if (family === 'skills') return `- skills: on (read: yes, write: ${yesNo(held.skillWriting)})`
        if (held.readOnly && (family === 'filesystem' || family === 'shared')) return `- ${name}: on (reads only)`
        return `- ${name}: on`
    })
    return [`Read only: ${yesNo(held.readOnly)}`, 'Capabilities:', ...lines].join('\n')
}

export function myCapabilitiesTool(ctx: RunContext): ToolSet {
    return {
        my_capabilities: tool({
            description: 'Read your capabilities as your Capabilities settings hold them for this run: each one on or off, whether you only read, and for skills whether you may write them or only read them.',
            inputSchema: z.object({}),
            execute: async () => describeCapabilities(ctx.agent.config),
        }),
    }
}
