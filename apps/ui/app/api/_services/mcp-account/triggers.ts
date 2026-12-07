import { triggerMethodSchema } from '@rerun/contracts'
import { z } from 'zod'

import {
    createTrigger as engineCreateTrigger,
    deleteTrigger as engineDeleteTrigger,
    fireTrigger as engineFireTrigger,
    getTrigger as engineGetTrigger,
    listTriggers as engineListTriggers,
    rotateTriggerToken as engineRotateTriggerToken,
    updateTrigger as engineUpdateTrigger,
} from '@/lib/engine/client'
import type { EngineTrigger, EngineTriggerMethod } from '@/lib/engine/types'
import { asString, mcpArg, parseArgs, requireConfirmation, requireString } from '@/lib/mcp/args'
import { MAX_TRIGGER_BODY_BYTES, triggerWebhookUrl } from '@/lib/triggers/webhook'

import { resolveAgentTarget } from '../chat.service'
import { followCoworker } from '../notification-audience.service'
import type { AccountToolHandler } from './context'
import { automationEffort, checkedModelPin } from './model-pin'

function parseTriggerMethod(value: string): EngineTriggerMethod {
    const parsed = triggerMethodSchema.safeParse(value.toUpperCase())
    if (!parsed.success) throw new Error(`Unknown HTTP method "${value}". Expected one of: ${triggerMethodSchema.options.join(', ')}`)
    return parsed.data
}

function asTriggerMethods(v: unknown): EngineTriggerMethod[] | undefined {
    if (v === undefined) return undefined
    if (!Array.isArray(v) || v.length === 0) throw new Error(`methods must be a non-empty array of: ${triggerMethodSchema.options.join(', ')}`)
    return [...new Set(v.map(entry => parseTriggerMethod(String(entry))))]
}

function asTriggerBody(v: unknown): string {
    if (v === undefined || v === null) return ''
    return typeof v === 'string' ? v : JSON.stringify(v)
}

function defaultContentType(body: string): string {
    if (!body) return ''
    const head = body.trimStart()[0]
    return head === '{' || head === '[' ? 'application/json' : 'text/plain'
}

// The public URL carries the token, so it stands in for it rather than being returned next to
// it: nothing here should invite the caller to recompose the URL by hand. It is built from the
// Rerun agent id, not the engine's local one, since that is what /api/t/... resolves.
async function projectTrigger(agentId: string, workspaceId: number, trigger: EngineTrigger) {
    return {
        slug: trigger.slug,
        name: trigger.name,
        description: trigger.description,
        body: trigger.body,
        methods: trigger.methods,
        enabled: trigger.enabled,
        connectionId: trigger.connectionId,
        model: trigger.model,
        effort: trigger.effort,
        lastFiredAt: trigger.lastFiredAt,
        fireCount: trigger.fireCount,
        url: trigger.token ? await triggerWebhookUrl(agentId, workspaceId, trigger.slug, trigger.token) : null,
    }
}

const agentIdArgs = z.object({ agentId: mcpArg.required('agentId') })
const triggerArgs = z.object({ agentId: mcpArg.required('agentId'), slug: mcpArg.required('slug') })

// A name and a body are required only to create a trigger, so they are checked once the call is
// known to create one.
const upsertTriggerArgs = z.object({
    agentId: mcpArg.required('agentId'),
    slug: mcpArg.string(),
    name: mcpArg.string(),
    description: mcpArg.string(),
    body: mcpArg.stringOrEmpty(),
    methods: mcpArg.read(asTriggerMethods),
    enabled: mcpArg.boolean(),
})

const testTriggerArgs = z.object({
    agentId: mcpArg.required('agentId'),
    slug: mcpArg.required('slug'),
    method: mcpArg.read(v => {
        const requested = asString(v)
        return requested ? parseTriggerMethod(requested) : undefined
    }),
    body: mcpArg.read(asTriggerBody),
    query: mcpArg.string(),
    contentType: mcpArg.string(),
})

export const triggerTools: Record<string, AccountToolHandler> = {
    list_triggers: async ({ actor, workspaceId, args }) => {
        const { agentId } = parseArgs(agentIdArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const triggers = await engineListTriggers(conn, engineAgentId)
        return { triggers: await Promise.all(triggers.map(trigger => projectTrigger(agentId, workspaceId, trigger))) }
    },

    upsert_trigger: async ({ actor, workspaceId, args, followerId, listConnections }) => {
        const { agentId, slug, name, description, body, methods, enabled } = parseArgs(upsertTriggerArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'manage', actor)
        const checked = await checkedModelPin(conn, engineAgentId, args, listConnections)
        const effort = await automationEffort(conn, engineAgentId, args, checked?.pin, async () => (slug ? await engineGetTrigger(conn, engineAgentId, slug) : null))

        const shared = { ...checked?.pin, ...(effort !== undefined ? { effort } : {}), description, body, methods, enabled }

        if (slug) {
            return await projectTrigger(agentId, workspaceId, await engineUpdateTrigger(conn, engineAgentId, slug, shared))
        }

        const trigger = await engineCreateTrigger(conn, engineAgentId, {
            ...checked?.pin,
            ...(effort !== undefined ? { effort } : {}),
            name: requireString(name, 'name'),
            description,
            body: requireString(body, 'body'),
            methods,
            enabled,
        })
        await followCoworker(followerId, agentId)

        return await projectTrigger(agentId, workspaceId, trigger)
    },

    test_trigger: async ({ actor, args }) => {
        const { agentId, slug, method: requested, body, query, contentType } = parseArgs(testTriggerArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const trigger = await engineGetTrigger(conn, engineAgentId, slug)
        const method = requested ?? trigger.methods[0] ?? 'POST'

        // Both of these would come back from the engine as a bare 404 or 405, which reads as
        // "the trigger you just created does not exist". Answer them before firing.
        if (!trigger.methods.includes(method)) throw new Error(`This trigger does not accept ${method}. It accepts: ${trigger.methods.join(', ')}.`)
        if (!trigger.enabled) throw new Error(`Trigger "${slug}" is disabled, and a disabled trigger turns every call away. Enable it with upsert_trigger before testing.`)

        const bodyBytes = Buffer.byteLength(body, 'utf8')
        if (bodyBytes > MAX_TRIGGER_BODY_BYTES) throw new Error(`The payload is ${bodyBytes} bytes, over the ${MAX_TRIGGER_BODY_BYTES} the public webhook accepts.`)

        const outcome = await engineFireTrigger(conn, engineAgentId, slug, {
            token: trigger.token,
            method,
            query: query ?? '',
            contentType: contentType ?? defaultContentType(body),
            body,
            bodyBytes,
        })

        if (!outcome.fired && outcome.held) return { slug, method, runId: null, sessionId: outcome.sessionId ?? null, held: true, note: 'The screening read this payload as orders planted for the coworker: its conversation was opened with nothing run, and the owner can run it anyway from there.' }
        if (!outcome.fired && outcome.status === 405) throw new Error(`This trigger does not accept ${method}. It accepts: ${(outcome.allow ?? trigger.methods).join(', ')}.`)
        if (!outcome.fired) throw new Error(`The engine turned the call away (${outcome.status}). A trigger disabled or deleted in the meantime answers exactly like a missing one.`)

        return { slug, method, runId: outcome.runId, sessionId: outcome.sessionId, note: 'The run started. Read the outcome with get_run.' }
    },

    rotate_trigger_token: async ({ actor, workspaceId, args }) => {
        const { agentId, slug } = parseArgs(triggerArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'manage', actor)
        const trigger = await engineRotateTriggerToken(conn, engineAgentId, slug)
        return { ...(await projectTrigger(agentId, workspaceId, trigger)), note: 'The previous URL no longer fires. Update every service configured with it.' }
    },

    delete_trigger: async ({ actor, args }) => {
        requireConfirmation(args, 'the webhook trigger and its URL')
        const { agentId, slug } = parseArgs(triggerArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'manage', actor)
        await engineDeleteTrigger(conn, engineAgentId, slug)
        return { slug, deleted: true }
    },
}
