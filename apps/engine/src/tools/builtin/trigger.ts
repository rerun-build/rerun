import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { ADDON_NAMES, addonSlugSchema, engineSlug, providerSchema, triggerMethodSchema } from '@rerun/contracts'
import { deleteTrigger, listTriggers, readTrigger, rotateTriggerToken, triggerExists, writeTrigger } from '../../triggers/loader.js'
import { triggerPublicUrl, urlLine } from '../../triggers/url.js'
import type { RunContext } from '../../runtime/context.js'
import { AUTOMATION_EFFORT_INPUT, PROVIDER_WITHOUT_MODEL, automationEffortRefusal, pinnedModel, savedEffortText } from './automation-model.js'

// The Chief of Staff's own triggers wake it without its account tools, like its routines. The group that
// reaches a coworker's triggers is named only to a run whose brief holds it.
const foremanTriggerNote = (coworkerTriggers: boolean) =>
    ` A run it starts has nobody in front of it and none of your account tools: when the work is a coworker's job, give that coworker the trigger instead${coworkerTriggers ? ' (coworker_triggers)' : ''}.`

function addonName(managedBy: string): string {
    const addon = addonSlugSchema.safeParse(managedBy)
    return addon.success ? ADDON_NAMES[addon.data] : managedBy
}

// The trigger of an add-on follows a setting of the app: changed here, the two would disagree and the
// coworker would stop waking up with the setting still on.
function managedElsewhere(trigger: { slug: string; managedBy: string | null; messages: unknown }): string | null {
    if (trigger.messages) return `Trigger ${trigger.slug} starts you on the messages a linked Mac receives: only a person sets it, so nothing was changed. The user changes, switches off or deletes it on your Triggers tab.`
    if (!trigger.managedBy) return null
    const addon = addonName(trigger.managedBy)
    return `Trigger ${trigger.slug} belongs to ${addon}: what wakes you there is a setting of the Rerun app, so nothing was changed. The user switches it on or off in Settings › Add-ons › ${addon}, or on your Triggers tab. You can still change its instruction with trigger_edit.`
}

export function triggerTools(ctx: RunContext): ToolSet {
    const id = ctx.agent.id
    const foremanNote = ctx.agent.config?.kind === 'foreman' ? foremanTriggerNote(!!ctx.agent.brief?.toolsOnDemand?.some(group => group.name === 'coworker_triggers')) : ''
    return {
        trigger_list: tool({
            description: 'List your triggers: webhooks, each with a public URL that starts a run when an external service calls it, and the ones a new iMessage on a linked Mac starts. Instruction bodies are not included here; read one in full with trigger_get.',
            inputSchema: z.object({}),
            execute: async () => {
                const triggers = await listTriggers(id)
                if (triggers.length === 0) return 'No webhook triggers yet.'
                return triggers
                    .map(t => {
                        const state = t.enabled ? `${t.fireCount} call(s)${t.lastFiredAt ? `, last ${t.lastFiredAt}` : ''}` : 'disabled'
                        return `- ${t.name} (${t.slug}): ${t.messages ? 'wakes you on a new iMessage' : t.managedBy ? `wakes you for ${addonName(t.managedBy)}` : t.methods.join('/')}, ${state}`
                    })
                    .join('\n')
            },
        }),
        trigger_create: tool({
            description:
                `Create a webhook trigger: a public URL that starts a run when an external service calls it. The body is the instruction you will execute, and the caller payload is attached to it. Give the returned URL to the user so they can paste it into the other service.${foremanNote}`,
            inputSchema: z.object({
                name: z.string(),
                description: z.string().describe('One line describing what this trigger reacts to'),
                body: z.string().describe('The instruction to run when the URL is called. The caller payload is appended to it.'),
                methods: z.array(triggerMethodSchema).optional().describe('HTTP methods the URL accepts. Defaults to POST only. Adding GET means any link preview can fire it.'),
                provider: providerSchema.optional().describe('Model provider to run this trigger under. Only with a model, and only for a provider plugged into this box.'),
                model: z.string().optional().describe('Model id to run this trigger under. Only if the user asks for one: left out, it follows your model.'),
                effort: AUTOMATION_EFFORT_INPUT,
            }),
            execute: async ({ name, description, body, methods, provider, model, effort }) => {
                const pin = await pinnedModel(ctx, provider, model)
                if ('refusal' in pin) return pin.refusal
                const effortRefused = automationEffortRefusal(ctx, effort, pin)
                if (effortRefused) return effortRefused
                const slug = engineSlug(name)
                const refusal = triggerExists(id, slug) ? managedElsewhere(await readTrigger(id, slug)) : null
                if (refusal) return refusal
                const trigger = await writeTrigger(id, { name, description, body, methods, ...pin, effort }, ctx.author)
                const url = await triggerPublicUrl(id, trigger)
                const effortText = savedEffortText(effort, trigger)
                return `Created trigger ${trigger.slug} (${trigger.methods.join('/')})${effortText && `, ${effortText}`}. ${urlLine(url)}`
            },
        }),
        trigger_get: tool({
            description:
                'Read one webhook trigger in full, including its instruction body and its public URL. Use this when the user asks where to call a trigger from, and always before changing a body so you edit what is actually there instead of rewriting it from memory.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!triggerExists(id, slug)) return `Trigger not found: ${slug}`
                const trigger = await readTrigger(id, slug)
                const address = trigger.messages ? `Started by ${trigger.messages.chats ? `the messages of ${trigger.messages.chats.map(chat => chat.name).join(', ')}` : 'any new iMessage'} on a linked Mac: it has no URL. The user sets it on your Triggers tab.` : trigger.managedBy ? `Called by Rerun itself for ${addonName(trigger.managedBy)}: it has no URL to give. Switched on and off in Settings › Add-ons.` : urlLine(await triggerPublicUrl(id, trigger))
                const lines = [
                    `${trigger.name} (${trigger.slug})`,
                    trigger.description ? `Description: ${trigger.description}` : '',
                    trigger.messages ? '' : `Methods: ${trigger.methods.join('/')}`,
                    `Enabled: ${trigger.enabled}`,
                    trigger.model ? `Model: ${trigger.model}${trigger.provider ? ` (${trigger.provider})` : ''}` : '',
                    trigger.effort ? `Effort: ${trigger.effort}` : '',
                    `Calls: ${trigger.fireCount}${trigger.lastFiredAt ? ` (last ${trigger.lastFiredAt})` : ''}`,
                    address,
                    '',
                    trigger.body,
                ]
                return lines.filter(Boolean).join('\n')
            },
        }),
        trigger_edit: tool({
            description:
                'Make a surgical edit to a webhook trigger body by replacing an exact string — this is the default way to change a body and it preserves everything else. Read the body with trigger_get first so oldString is an exact excerpt. Prefer this over trigger_update for any partial change. By default oldString must match exactly once.',
            inputSchema: z.object({
                slug: z.string(),
                oldString: z.string().describe('The exact text to replace'),
                newString: z.string().describe('The text to insert in its place'),
                replaceAll: z.boolean().default(false).describe('Replace every occurrence instead of requiring a unique match'),
            }),
            execute: async ({ slug, oldString, newString, replaceAll }) => {
                if (!triggerExists(id, slug)) return `Trigger not found: ${slug}`
                if (oldString === newString) return 'oldString and newString are identical; nothing to do.'
                const current = await readTrigger(id, slug)
                if (current.messages) return managedElsewhere(current)
                const occurrences = current.body.split(oldString).length - 1
                if (occurrences === 0)
                    return `oldString not found in ${slug}. Call trigger_get to read the current body, then retry with an exact excerpt of it. Never fall back to rewriting the whole body from memory.`
                if (occurrences > 1 && !replaceAll) return `oldString matches ${occurrences} times in ${slug}; pass replaceAll or provide a more specific string.`
                const body = replaceAll ? current.body.split(oldString).join(newString) : current.body.replace(oldString, newString)
                await writeTrigger(id, {
                    name: current.name,
                    description: current.description,
                    body,
                    methods: current.methods,
                    enabled: current.enabled,
                    provider: current.provider,
                    model: current.model,
                })
                return `Edited trigger ${slug} (${occurrences} replacement${occurrences === 1 ? '' : 's'})`
            },
        }),
        trigger_update: tool({
            description:
                'Update a webhook trigger: its description, instruction body, accepted HTTP methods, model, effort, or enable/disable it. The name and URL cannot change. Passing body overwrites the entire instruction body, discarding all of its existing content: use it ONLY for a deliberate full rewrite of a body you have just read with trigger_get, never for one you reconstructed from memory. For ANY partial change to the body, use trigger_edit instead.',
            inputSchema: z.object({
                slug: z.string(),
                description: z.string().optional(),
                body: z.string().optional(),
                methods: z.array(triggerMethodSchema).optional(),
                enabled: z.boolean().optional(),
                provider: providerSchema.optional().describe('Model provider to run this trigger under. Only with a model, and only for a provider plugged into this box.'),
                model: z.string().optional().describe('Model id to run this trigger under. Only if the user asks for one.'),
                effort: AUTOMATION_EFFORT_INPUT,
            }),
            execute: async ({ slug, description, body, methods, enabled, provider, model, effort }) => {
                if (!triggerExists(id, slug)) return `Trigger not found: ${slug}`
                if (provider && !model) return PROVIDER_WITHOUT_MODEL
                const pin = model ? await pinnedModel(ctx, provider, model) : {}
                if ('refusal' in pin) return pin.refusal
                const current = await readTrigger(id, slug)
                const switched = enabled !== undefined && enabled !== current.enabled
                const calledOtherwise = methods !== undefined && (methods.length !== current.methods.length || methods.some(method => !current.methods.includes(method)))
                const refusal = current.messages || switched || calledOtherwise ? managedElsewhere(current) : null
                if (refusal) return refusal
                const effortRefused = automationEffortRefusal(ctx, effort, pin, current)
                if (effortRefused) return effortRefused
                const saved = await writeTrigger(id, {
                    name: current.name,
                    description: description ?? current.description,
                    body: body ?? current.body,
                    methods: methods ?? current.methods,
                    enabled: enabled ?? current.enabled,
                    ...pin,
                    effort,
                })
                const effortText = savedEffortText(effort, saved)
                const changes = effortText && `; ${effortText}`
                if (body !== undefined && body !== current.body) return `Updated trigger ${slug} (body replaced: ${current.body.length} → ${body.length} chars)${changes}`
                return `Updated trigger ${slug}${changes}`
            },
        }),
        trigger_rotate_token: tool({
            description: 'Rotate a webhook trigger secret, which changes its public URL. Every service already calling the old URL stops working, so confirm with the user first.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!triggerExists(id, slug)) return `Trigger not found: ${slug}`
                const refusal = managedElsewhere(await readTrigger(id, slug))
                if (refusal) return refusal
                const trigger = await rotateTriggerToken(id, slug)
                const url = await triggerPublicUrl(id, trigger)
                return `Rotated the secret of ${slug}. ${urlLine(url)}`
            },
        }),
        trigger_delete: tool({
            description: 'Delete a webhook trigger. Its URL stops working immediately.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!triggerExists(id, slug)) return `Trigger not found: ${slug}`
                const refusal = managedElsewhere(await readTrigger(id, slug))
                if (refusal) return refusal
                await deleteTrigger(id, slug)
                return `Deleted trigger ${slug}`
            },
        }),
    }
}
