import { Hono } from 'hono'
import { createTriggerSchema, engineSlug, keptAutomationRoute, SCREEN_MAX_CHARS, triggerFireSchema, updateTriggerSchema } from '@rerun/contracts'
import { deleteTrigger, isSafeSlug, listTriggers, readTrigger, rotateTriggerToken, triggerExists, writeTrigger } from '../../triggers/loader.js'
import { buildTriggerMessage, callerText } from '../../triggers/message.js'
import { headerOf, tokenMatches, verifyTriggerCall } from '../../triggers/verify.js'
import { claimDelivery, releaseDelivery } from '../../triggers/deliveries.js'
import { vaultVariablesFor } from '../../vault/runtime.js'
import { logger } from '../../lib/logger.js'
import { fireTrigger } from '../../runtime/trigger-runner.js'
import { holdTrigger } from '../../runtime/held-trigger.js'
import { getAgent } from '../../agents/registry.js'
import { screenWithHub } from '../../security/screen.js'
import { nowIso } from '../../lib/ids.js'
import { badRequest, conflict } from '../../lib/errors.js'

export const triggerRoutes = new Hono()

triggerRoutes.get('/', async c => {
    const agentId = c.req.param('id')!
    return c.json({ triggers: await listTriggers(agentId) })
})

triggerRoutes.post('/', async c => {
    const agentId = c.req.param('id')!
    const body = createTriggerSchema.parse(await c.req.json())
    const slug = engineSlug(body.name)
    // Written again under its name, a webhook is updated; a trigger on messages is not one, and neither
    // takes the place of the other.
    if (triggerExists(agentId, slug) && (body.messages || (await readTrigger(agentId, slug)).messages)) throw conflict('a trigger with this name already exists')
    const trigger = await writeTrigger(agentId, body)
    return c.json(trigger, 201)
})

triggerRoutes.get('/:slug', async c => {
    const agentId = c.req.param('id')!
    const slug = c.req.param('slug')
    if (!triggerExists(agentId, slug)) return c.json({ error: 'trigger not found' }, 404)
    return c.json(await readTrigger(agentId, slug))
})

triggerRoutes.patch('/:slug', async c => {
    const agentId = c.req.param('id')!
    const slug = c.req.param('slug')
    if (!triggerExists(agentId, slug)) return c.json({ error: 'trigger not found' }, 404)
    const current = await readTrigger(agentId, slug)
    const body = updateTriggerSchema.parse(await c.req.json())
    if (body.messages && !current.messages) throw badRequest('this trigger is a webhook')
    const trigger = await writeTrigger(agentId, {
        name: current.name,
        description: body.description ?? current.description,
        body: body.body ?? current.body,
        methods: body.methods ?? current.methods,
        enabled: body.enabled ?? current.enabled,
        connectionId: body.connectionId !== undefined ? body.connectionId : current.connectionId,
        provider: body.provider !== undefined ? body.provider : current.provider,
        model: body.model !== undefined ? body.model : current.model,
        effort: body.effort !== undefined ? body.effort : current.effort,
        smartRoute: keptAutomationRoute(body, current),
        // Left to writeTrigger, which keeps what the file has: falling back on `current` here would
        // drop a block it could not read.
        verification: body.verification,
        trusted: body.trusted,
        deliveryHeader: body.deliveryHeader,
        conversationKey: body.conversationKey,
        managedBy: body.managedBy,
        messages: body.messages,
    })
    return c.json(trigger)
})

triggerRoutes.post('/:slug/rotate', async c => {
    const agentId = c.req.param('id')!
    const slug = c.req.param('slug')
    if (!triggerExists(agentId, slug)) return c.json({ error: 'trigger not found' }, 404)
    if ((await readTrigger(agentId, slug)).messages) throw badRequest('this trigger has no URL')
    return c.json(await rotateTriggerToken(agentId, slug))
})

// Reached from the public URL through the UI proxy. Every rejection that is not a method
// mismatch answers 404, so an anonymous caller cannot probe which triggers exist.
triggerRoutes.post('/:slug/fire', async c => {
    const agentId = c.req.param('id')!
    const slug = c.req.param('slug')
    if (!isSafeSlug(slug) || !triggerExists(agentId, slug)) return c.json({ error: 'trigger not found' }, 404)

    const fire = triggerFireSchema.parse(await c.req.json())
    const trigger = await readTrigger(agentId, slug)
    if (!trigger.enabled || !trigger.token || !tokenMatches(fire.token, trigger.token)) return c.json({ error: 'trigger not found' }, 404)
    if (!trigger.methods.includes(fire.method)) return c.json({ error: 'method not allowed', allow: trigger.methods }, 405)

    if (trigger.unreadableVerification !== undefined) {
        logger.warn({ agent: agentId, trigger: slug, reason: 'unreadable-verification' }, 'trigger call refused by its verification')
        return c.json({ error: 'trigger not found' }, 404)
    }
    const agent = await getAgent(agentId)
    const checked = verifyTriggerCall(trigger.verification, fire, name => vaultVariablesFor(agent)[name])
    if (!checked.ok) {
        logger.warn({ agent: agentId, trigger: slug, reason: checked.reason }, 'trigger call refused by its verification')
        return c.json({ error: 'trigger not found' }, 404)
    }
    const call = checked.fire

    const deliveryId = trigger.deliveryHeader ? headerOf(call, trigger.deliveryHeader) : ''
    // A redelivery answers like a success, so its sender stops retrying. Checked before the token's
    // `jti`: a sender retrying a call it already made sends the same token.
    if (deliveryId && !(await claimDelivery(agentId, slug, deliveryId))) return c.json({ runId: null, sessionId: null, triggerSlug: slug, duplicate: true }, 200)
    // A token meant for one call that comes again in another delivery is a replay: refused like a bad one.
    const { replayKey } = checked
    if (replayKey && !(await claimDelivery(agentId, slug, replayKey))) {
        if (deliveryId) await releaseDelivery(agentId, slug, deliveryId)
        logger.warn({ agent: agentId, trigger: slug, reason: 'replayed-jwt' }, 'trigger call refused by its verification')
        return c.json({ error: 'trigger not found' }, 404)
    }

    const verified = trigger.verification !== null
    try {
        const message = buildTriggerMessage(trigger, call, nowIso())
        // What the caller wrote is read for orders planted for the coworker before any model reads it;
        // a payload read as one opens its conversation held, with no run. Not read: a member's own mail,
        // written to the coworker so always addressing it, which the screening takes for planted; and a
        // call whose sender the trigger verified and trusts. What the run reads through its tools is
        // screened either way.
        const unscreened = fire.fromMember || trigger.trusted
        const screened = unscreened ? null : await screenWithHub(agent, { kind: 'trigger', source: `trigger:${slug}`, content: callerText(call).slice(0, SCREEN_MAX_CHARS) })
        const holdReason = screened?.verdict === 'injection' ? 'injection' : (fire.hold ?? null)
        if (holdReason) {
            const { sessionId } = await holdTrigger(agentId, trigger, message, holdReason, call.readOnly)
            // `verified` lets the hub give the ids to a caller that proved who it is.
            return c.json({ runId: null, sessionId, triggerSlug: slug, held: true, ...(verified ? { verified: true } : {}) }, 202)
        }
        const fired = await fireTrigger(agentId, trigger, message, call)
        return c.json({ ...fired, triggerSlug: slug }, 202)
    } catch (err) {
        if (deliveryId) await releaseDelivery(agentId, slug, deliveryId)
        if (replayKey) await releaseDelivery(agentId, slug, replayKey)
        throw err
    }
})

triggerRoutes.delete('/:slug', async c => {
    const agentId = c.req.param('id')!
    const slug = c.req.param('slug')
    if (!triggerExists(agentId, slug)) return c.json({ error: 'trigger not found' }, 404)
    await deleteTrigger(agentId, slug)
    return c.json({ deleted: slug })
})
