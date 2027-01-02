import { FOREMAN_INTENT_PART, FOREMAN_POST_NOTE_TOOL, type ForemanToolGroup, type ForemanToolSpec } from '@rerun/contracts'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { ACCOUNT_HUB_TIMEOUT_MS, callHub, runHubSerially } from '../../runtime/hub.js'
import { HITL_TOOL_SET } from './hitl.js'

// The CLI bridge only exposes tools whose input schema is zod, so the JSON Schema the hub sends
// is converted rather than wrapped. A schema zod cannot read drops that one tool, not the run.
function inputSchemaOf(spec: ForemanToolSpec, ctx: RunContext): z.ZodType | null {
    try {
        return z.fromJSONSchema(spec.inputSchema as Parameters<typeof z.fromJSONSchema>[0])
    } catch (err) {
        ctx.logger.warn({ tool: spec.name, err }, 'foreman tool schema rejected')
        return null
    }
}

function hubTool(spec: ForemanToolSpec, inputSchema: z.ZodType, ctx: RunContext) {
    const asking = spec.name === FOREMAN_POST_NOTE_TOOL ? { currentSessionId: ctx.sessionId } : {}
    const call = (args: unknown) => callHub(ctx.agent, spec.name, { ...((args ?? {}) as Record<string, unknown>), ...asking }, ACCOUNT_HUB_TIMEOUT_MS)
    return tool({
        description: spec.description,
        inputSchema,
        execute: args => (spec.serial ? runHubSerially(() => call(args)) : call(args)),
    })
}

// Transient, so the gesture reaches the open browser once and is gone: a reload must not reopen
// every panel the foreman ever pointed at.
function intentTool(spec: ForemanToolSpec, inputSchema: z.ZodType, ctx: RunContext) {
    return tool({
        description: spec.description,
        inputSchema,
        execute: async input => {
            if (!ctx.writer) return { ok: false, error: 'No browser is watching this conversation.' }
            ctx.writer.write({ type: FOREMAN_INTENT_PART, data: { tool: spec.name, input }, transient: true })
            return { ok: true }
        },
    })
}

export function foremanTools(ctx: RunContext): ToolSet {
    const tools: ToolSet = {}
    for (const spec of ctx.agent.brief?.tools ?? []) {
        if (HITL_TOOL_SET.has(spec.name)) continue
        // Two conversations would answer each other for ever.
        if (ctx.openedByNote && spec.name === FOREMAN_POST_NOTE_TOOL) continue
        const inputSchema = inputSchemaOf(spec, ctx)
        if (!inputSchema) continue
        tools[spec.name] = spec.kind === 'intent' ? intentTool(spec, inputSchema, ctx) : hubTool(spec, inputSchema, ctx)
    }
    return tools
}

// The groups of hub tools the brief asks to keep off the list sent to the model. A board gesture is
// never held back, whatever the brief says: it only works called right away.
export function foremanToolGroups(ctx: RunContext, tools: ToolSet): ForemanToolGroup[] {
    const hubTools = new Set((ctx.agent.brief?.tools ?? []).filter(spec => spec.kind === 'hub' && Object.hasOwn(tools, spec.name)).map(spec => spec.name))
    return (ctx.agent.brief?.toolsOnDemand ?? []).map(group => ({ ...group, tools: group.tools.filter(name => hubTools.has(name)) })).filter(group => group.tools.length > 0)
}
