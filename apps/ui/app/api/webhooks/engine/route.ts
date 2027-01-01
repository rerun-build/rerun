import { after } from 'next/server'
import { isRecord } from '@rerun/contracts'

import { alertEndingSignIn, alertSignedOutAccounts, closeReconnectedAccounts, releaseSignedOutSessions } from '@/app/api/_services/ai-account-alert.service'
import { recordGettingStartedEvent } from '@/app/api/_services/getting-started.service'
import { followAuthorOfCreatedTask } from '@/app/api/_services/notification-audience.service'
import { liftLimitPause, markRunInConversation, recordNotification, touchConversation } from '@/app/api/_services/notification.service'
import { alertLostVaultEntry } from '@/app/api/_services/vault-alert.service'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { engineAccountSignedOutSchema, engineCreatedEventSchema, engineSessionWrittenSchema, engineSignInEndingSchema, engineVaultSignedOutSchema, engineWebhookEventSchema, notificationPayloadSchema } from '@/lib/engine/types'
import { bearerToken } from '@/lib/secure-compare'
import { aiAccountStateKey, emitConnectionEvent, emitEngineWebhook, emitScheduleFiredInConversation } from '@/lib/webhooks/hub-events'

export async function POST(req: Request) {
    const token = bearerToken(req)
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const engine = await authenticateEngineToken(token)
    if (!engine) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    let body: unknown
    try {
        body = await req.json()
    } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const created = engineCreatedEventSchema.safeParse(body)
    if (created.success) {
        await Promise.all([recordGettingStartedEvent(engine.workspaceId, created.data.event), followAuthorOfCreatedTask(engine.workspaceId, created.data)])
        // After the response: it asks the machine that is waiting for it.
        if (created.data.event === 'box.connection.connected') {
            const provider = created.data.message ?? null
            after(() => Promise.all([closeReconnectedAccounts(engine.workspaceId), releaseSignedOutSessions(engine.workspaceId, provider)]))
            if (provider) after(() => emitConnectionEvent({ workspaceId: engine.workspaceId, stateKey: aiAccountStateKey(provider) }, 'connection.connected', { kind: 'ai_provider', key: provider }))
        }
        return Response.json({ ok: true }, { status: 202 })
    }

    const forwarded = engineWebhookEventSchema.safeParse(body)
    if (forwarded.success) {
        const event = forwarded.data
        if (event.event === 'agent.run.started' && event.sessionId) await liftLimitPause(engine.workspaceId, event.agentId, event.sessionId).catch(err => console.error('[webhooks:engine] lifting the paused session failed', err))
        // Every call of one conversation carries on the same thread of the coworker called (RER-1645): only
        // the first opens it, and the next ones say they work there by their run alone.
        const starter = event.metadata?.starter
        if (event.event === 'agent.run.started' && event.sessionId && isRecord(starter) && starter.kind === 'coworker') await markRunInConversation(engine.workspaceId, event.agentId, event.sessionId, true).catch(err => console.error('[webhooks:engine] marking the thread of a call failed', err))
        // A run back from its plan's pause names no routine: it carries on an occurrence that already fired.
        const firedRoutine = typeof event.metadata?.scheduleSlug === 'string' && event.metadata.scheduleSlug !== ''
        if (event.event === 'agent.run.started' && event.sessionId && event.source === 'schedule' && firedRoutine) {
            const carriesOn = event.metadata?.inConversation === true
            const inConversation = await markRunInConversation(engine.workspaceId, event.agentId, event.sessionId, carriesOn).catch(err => {
                console.error('[webhooks:engine] marking the conversation of a routine run failed', err)
                return false
            })
            if (inConversation) after(() => emitScheduleFiredInConversation(engine.workspaceId, event))
        }
        after(() => emitEngineWebhook(engine.workspaceId, event))
        return Response.json({ ok: true }, { status: 202 })
    }

    const written = engineSessionWrittenSchema.safeParse(body)
    if (written.success) {
        await touchConversation(engine.workspaceId, written.data.agentId, written.data.sessionId)
        return Response.json({ ok: true }, { status: 202 })
    }

    const signedOut = engineVaultSignedOutSchema.safeParse(body)
    if (signedOut.success) {
        const { message, metadata } = signedOut.data
        const key = typeof metadata?.slug === 'string' ? metadata.slug : typeof metadata?.itemId === 'string' ? metadata.itemId : 'vault'
        after(() => emitConnectionEvent({ workspaceId: engine.workspaceId }, 'connection.expired', { kind: 'vault', key, label: message ?? null }))
        const itemId = typeof metadata?.itemId === 'string' ? metadata.itemId : null
        // After the response: it reads the entry on the machine that is waiting for it.
        if (itemId) after(() => alertLostVaultEntry(engine.workspaceId, itemId))
        return Response.json({ ok: true }, { status: 202 })
    }

    const accountSignedOut = engineAccountSignedOutSchema.safeParse(body)
    if (accountSignedOut.success) {
        // After the response: it reads the accounts on the machine that is waiting for it.
        after(() => alertSignedOutAccounts(engine.workspaceId, accountSignedOut.data.message ?? null))
        return Response.json({ ok: true }, { status: 202 })
    }

    const signInEnding = engineSignInEndingSchema.safeParse(body)
    if (signInEnding.success) {
        after(() => alertEndingSignIn(engine.workspaceId, signInEnding.data.metadata.connectionId))
        return Response.json({ ok: true }, { status: 202 })
    }

    const parsed = notificationPayloadSchema.safeParse(body)
    if (!parsed.success) return Response.json({ error: 'Invalid payload' }, { status: 400 })

    const result = await recordNotification(token, parsed.data)
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status })

    return Response.json({ ok: true }, { status: 202 })
}
