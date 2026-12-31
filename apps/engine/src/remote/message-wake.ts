import { createHash } from 'node:crypto'
import { MESSAGES_TRIGGER_SOURCE, SCREEN_MAX_CHARS, watchesMessage, type MessageWatch, type ReceivedMessage, type TriggeringMessage } from '@rerun/contracts'
import { listAgentIdsOnDisk } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { HttpError } from '../lib/errors.js'
import { nowIso } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'
import { holdTrigger } from '../runtime/held-trigger.js'
import { fireTrigger } from '../runtime/trigger-runner.js'
import { screenWithHub } from '../security/screen.js'
import { claimDelivery, releaseDelivery } from '../triggers/deliveries.js'
import { listTriggers, onTriggersChanged, type Trigger } from '../triggers/loader.js'
import { buildTriggerMessage, callerText } from '../triggers/message.js'
import type { RemoteConnection } from './connection.js'
import { messagesBlockedBy } from './messages-chats.js'
import { liveConnection, liveConnections, onRemoteConnect, onRemoteEvent } from './registry.js'
import { getComputer } from './store.js'

// A message a linked Mac receives starts the coworkers whose trigger listens to it. The engine tells each
// Mac what they listen to, all of them together, at each connection and each change; the Mac then tells
// each such message until it is acknowledged, so one that came while the engine was away is not lost.

const REWATCH_MS = 60_000
const MAX_WATCHED_CHATS = 2000
// The clock of the sender's side may run behind this one.
const CLOCK_SLACK_MS = 60_000
// A message this engine keeps failing on is let go, rather than hold back the ones behind it.
const MAX_ATTEMPTS = 10

type MessagesTriggerOf = { agentId: string; trigger: Trigger; messages: NonNullable<Trigger['messages']> }

async function triggersOn(computerId: string): Promise<MessagesTriggerOf[]> {
    const found: MessagesTriggerOf[] = []
    for (const agentId of await listAgentIdsOnDisk()) {
        for (const trigger of await listTriggers(agentId)) {
            if (trigger.enabled && trigger.messages?.computerId === computerId) found.push({ agentId, trigger, messages: trigger.messages })
        }
    }
    return found
}

const watchOf = ({ messages }: MessagesTriggerOf): MessageWatch => ({ imessage: messages.chats === null, chats: messages.chats?.map(chat => chat.id) ?? [] })

function watchOfAll(triggers: MessagesTriggerOf[]): MessageWatch {
    const watches = triggers.map(watchOf)
    return { imessage: watches.some(watch => watch.imessage), chats: [...new Set(watches.flatMap(watch => watch.chats))].sort().slice(0, MAX_WATCHED_CHATS) }
}

// What each connection was last told to listen to.
const told = new WeakMap<RemoteConnection, string>()

function tellWatch(connection: RemoteConnection): Promise<void> {
    return withKeyedLock(`message-watch:${connection.computerId}`, async () => {
        if (!connection.open) return
        if (messagesBlockedBy(connection)) return void told.delete(connection)
        const watch = watchOfAll(await triggersOn(connection.computerId))
        const wanted = JSON.stringify(watch)
        if (told.get(connection) === wanted) return
        await connection.call('apps.watch', watch)
        told.set(connection, wanted)
    }).catch(err => {
        logger.warn({ err, computerId: connection.computerId }, 'a computer was not told which messages to listen to')
        if (connection.open) setTimeout(() => void tellWatch(connection), REWATCH_MS).unref()
    })
}

function bodyOf(message: ReceivedMessage, handle: string): string {
    const { chat, from, service, text, attachments } = message
    return JSON.stringify({ computer: `#${handle}`, conversation: chat, from, service, text, attachments } satisfies TriggeringMessage)
}

// The identifier of a conversation is a phone number or an address: only its digest names it here, so
// none ends up in a log.
const conversationKey = (trigger: Trigger, chatId: string) => `${MESSAGES_TRIGGER_SOURCE}:${trigger.slug}:${createHash('sha256').update(chatId).digest('hex').slice(0, 24)}`

async function wake({ agentId, trigger }: MessagesTriggerOf, message: ReceivedMessage, handle: string): Promise<void> {
    if (!(await claimDelivery(agentId, trigger.slug, message.id))) return
    try {
        const agent = await getAgent(agentId)
        const body = bodyOf(message, handle)
        const call = { token: '', method: 'POST' as const, query: '', contentType: 'application/json', body, bodyBytes: Buffer.byteLength(body), headers: {} }
        const text = buildTriggerMessage(trigger, call, nowIso(), MESSAGES_TRIGGER_SOURCE)
        const screened = await screenWithHub(agent, { kind: 'trigger', source: `trigger:${trigger.slug}`, content: callerText(call).slice(0, SCREEN_MAX_CHARS) })
        if (screened.verdict === 'injection') await holdTrigger(agentId, trigger, text)
        else await fireTrigger(agentId, trigger, text, undefined, {}, { key: conversationKey(trigger, message.chat.id), title: message.chat.name || message.from.name || message.from.handle })
    } catch (err) {
        // A coworker switched off or out of credit: said again, the message would be refused again.
        if (err instanceof HttpError && err.status < 500) return logger.info({ agent: agentId, trigger: trigger.slug, reason: err.message }, 'message received without a run')
        await releaseDelivery(agentId, trigger.slug, message.id)
        throw err
    }
}

const delivering = new Set<string>()
const attempts = new Map<string, number>()

async function receive(computerId: string, message: ReceivedMessage, connection: RemoteConnection): Promise<void> {
    const key = `${computerId}:${message.id}`
    if (delivering.has(key)) return
    delivering.add(key)
    try {
        const listening = (await triggersOn(computerId)).filter(item => watchesMessage(watchOf(item), { chatId: message.chat.id, service: message.service }))
        if (listening.length === 0) void tellWatch(connection)
        const handle = (await getComputer(computerId))?.handle ?? 'computer'
        let failed = false
        for (const item of listening) {
            if (Date.parse(message.at) < Date.parse(item.messages.since) - CLOCK_SLACK_MS) continue
            await wake(item, message, handle).catch(err => {
                failed = true
                logger.error({ err, agent: item.agentId, trigger: item.trigger.slug }, 'a message received did not start its run')
            })
        }
        const tried = (attempts.get(key) ?? 0) + 1
        if (failed && tried < MAX_ATTEMPTS) return void attempts.set(key, tried)
        attempts.delete(key)
        // The socket may have been replaced meanwhile.
        ;(liveConnection(computerId) ?? connection).acknowledgeMessage(message.id)
    } finally {
        delivering.delete(key)
    }
}

export function startMessageWakes(): () => void {
    const stops = [
        onRemoteConnect((_computerId, connection) => void tellWatch(connection)),
        onRemoteEvent((computerId, event, connection) => {
            if (event.event === 'status') void tellWatch(connection)
            if (event.event === 'message.received') receive(computerId, event.message, connection).catch(err => logger.warn({ err, computerId }, 'message received not handled'))
        }),
        onTriggersChanged(() => {
            for (const connection of liveConnections()) void tellWatch(connection)
        }),
    ]
    for (const connection of liveConnections()) void tellWatch(connection)
    return () => {
        for (const stop of stops) stop()
    }
}
