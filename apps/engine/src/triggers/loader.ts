import { readFile, readdir, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import matter from 'gray-matter'
import { z } from 'zod'
import { engineSlug, asAutomationRoute, asReasoningEffort, keptAutomationRoute, providerSchema, triggerMethodSchema, triggerVerificationSchema, messagesTriggerSchema, type AutomationRoute, type MessageAuthor, type MessagesTrigger, type Provider, type ReasoningEffort, type TriggerMethod, type TriggerVerification } from '@rerun/contracts'
import { parseFrontmatter } from '../lib/frontmatter.js'
import { triggerFile, triggersDir } from '../config/paths.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { newId, nowIso } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { authorMetadata, sendNotification } from '../runtime/notify.js'

export type Trigger = {
    slug: string
    name: string
    description: string
    enabled: boolean
    token: string
    methods: TriggerMethod[]
    lastFiredAt: string | null
    fireCount: number
    connectionId: string | null
    provider: Provider | null
    model: string | null
    // How long the model thinks on this trigger's runs; null follows the agent.
    effort: ReasoningEffort | null
    // The route Smart routing gave it when it was saved; null when it is not on Smart routing.
    smartRoute: AutomationRoute | null
    verification: TriggerVerification | null
    // A block the contract refuses, kept as written: the trigger refuses every call, and the next
    // write of the file keeps it until someone sets a verification again.
    unreadableVerification?: unknown
    // A verified call's own text is not screened. Read as false without a verification.
    trusted: boolean
    deliveryHeader: string | null
    // Read from each call's payload: calls that render the same key share one conversation.
    conversationKey: string | null
    // The add-on whose setting it follows; null for a trigger someone made.
    managedBy: string | null
    // Started by the messages of a linked Mac received from `since` on; null for a webhook.
    messages: (MessagesTrigger & { since: string }) | null
    body: string
    createdAt: string
}

export type TriggerInput = {
    name: string
    description?: string
    body: string
    methods?: TriggerMethod[]
    enabled?: boolean
    connectionId?: string | null
    provider?: Provider | null
    model?: string | null
    effort?: ReasoningEffort | null
    smartRoute?: AutomationRoute | null
    verification?: TriggerVerification | null
    trusted?: boolean
    deliveryHeader?: string | null
    conversationKey?: string | null
    managedBy?: string | null
    messages?: MessagesTrigger | null
}

// Told each time a coworker's triggers change on disk, for whoever follows what they listen to.
const changeListeners = new Set<() => void>()

export function onTriggersChanged(listener: () => void): () => void {
    changeListeners.add(listener)
    return () => changeListeners.delete(listener)
}

function triggersChanged(): void {
    for (const listener of changeListeners) listener()
}

const PROVIDERS: Provider[] = providerSchema.options
const METHODS: TriggerMethod[] = triggerMethodSchema.options
const DEFAULT_METHODS: TriggerMethod[] = ['POST']

// Unlike a schedule slug, a trigger slug reaches the loader from an unauthenticated public URL,
// so it is matched against this before it ever touches a path.
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export function isSafeSlug(slug: string): boolean {
    return SLUG_RE.test(slug)
}

function newTriggerToken(): string {
    return newId()
}

function str(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null
}

function toProvider(value: unknown): Provider | null {
    return typeof value === 'string' && (PROVIDERS as string[]).includes(value) ? (value as Provider) : null
}

function toMethods(value: unknown): TriggerMethod[] {
    if (!Array.isArray(value)) return DEFAULT_METHODS
    const methods = value.filter((m): m is TriggerMethod => typeof m === 'string' && (METHODS as string[]).includes(m))
    return methods.length > 0 ? methods : DEFAULT_METHODS
}

// A hand-edited block the contract does not accept closes the trigger instead of opening it: read as
// no block at all, the URL alone would let every call through.
function toVerification(value: unknown): Pick<Trigger, 'verification' | 'unreadableVerification'> {
    if (value === undefined || value === null) return { verification: null }
    const parsed = triggerVerificationSchema.safeParse(value)
    return parsed.success ? { verification: parsed.data } : { verification: null, unreadableVerification: value }
}

function toMessages(value: unknown): Trigger['messages'] {
    const parsed = messagesTriggerSchema.extend({ since: z.string() }).safeParse(value)
    return parsed.success ? parsed.data : null
}

// What it listens to, whatever the order its conversations come in and the names they go by today.
const listensTo = ({ computerId, chats }: MessagesTrigger) => JSON.stringify([computerId, chats && chats.map(chat => chat.id).sort()])

// Listening again, or to something else, starts from now: what came in before is never caught up.
function messagesAfter(input: TriggerInput, existing: Trigger | null, enabled: boolean): Trigger['messages'] {
    const source = input.messages ?? existing?.messages
    if (!source) return null
    const { computerId, chats } = source
    const before = existing?.messages
    const kept = before && existing.enabled && enabled && listensTo(before) === listensTo(source)
    return { computerId, chats, since: kept ? before.since : nowIso() }
}

function toTrigger(slug: string, raw: string): Trigger {
    const { data, body } = parseFrontmatter(raw)
    return {
        slug,
        name: typeof data.name === 'string' ? data.name : slug,
        description: typeof data.description === 'string' ? data.description : '',
        enabled: data.enabled !== false,
        token: typeof data.token === 'string' ? data.token : '',
        methods: toMethods(data.methods),
        lastFiredAt: str(data.lastFiredAt),
        fireCount: typeof data.fireCount === 'number' && Number.isFinite(data.fireCount) ? data.fireCount : 0,
        connectionId: str(data.connection),
        provider: toProvider(data.provider),
        model: str(data.model),
        effort: asReasoningEffort(data.effort),
        smartRoute: asAutomationRoute(data.smartRoute),
        ...toVerification(data.verification),
        trusted: data.trusted === true && data.verification !== undefined && data.verification !== null,
        deliveryHeader: str(data.deliveryHeader),
        conversationKey: str(data.conversationKey),
        managedBy: str(data.managedBy),
        messages: toMessages(data.messages),
        body: body.trim(),
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    }
}

function serialize(trigger: Trigger): string {
    return matter.stringify(`\n${trigger.body.trim()}\n`, {
        name: trigger.name,
        description: trigger.description,
        enabled: trigger.enabled,
        token: trigger.token,
        methods: trigger.methods,
        lastFiredAt: trigger.lastFiredAt,
        fireCount: trigger.fireCount,
        connection: trigger.connectionId,
        provider: trigger.provider,
        model: trigger.model,
        // Written only when set, so every other trigger keeps the file it had.
        ...(trigger.effort ? { effort: trigger.effort } : {}),
        ...(trigger.smartRoute ? { smartRoute: trigger.smartRoute } : {}),
        ...(trigger.verification ? { verification: trigger.verification } : trigger.unreadableVerification !== undefined ? { verification: trigger.unreadableVerification } : {}),
        ...(trigger.trusted ? { trusted: true } : {}),
        ...(trigger.deliveryHeader ? { deliveryHeader: trigger.deliveryHeader } : {}),
        ...(trigger.conversationKey ? { conversationKey: trigger.conversationKey } : {}),
        ...(trigger.managedBy ? { managedBy: trigger.managedBy } : {}),
        ...(trigger.messages ? { messages: trigger.messages } : {}),
        createdAt: trigger.createdAt,
    })
}

// The archive ships a trigger the way it ships a `.env`: every field the copy needs, none of the
// ones that belong to this box. The token is emptied rather than kept, and the webhook arrives off
// so a copy only starts listening once its installation is over. Serializing lives here because
// the file format is the loader's, and an archive writing its own front matter would drift.
// The copy holds no account of the add-on yet, so nothing manages its trigger there.
export function redactTriggerForArchive(trigger: Trigger): string {
    return serialize({ ...trigger, token: '', enabled: false, lastFiredAt: null, fireCount: 0, managedBy: null })
}

export function triggerExists(agentId: string, slug: string): boolean {
    return isSafeSlug(slug) && existsSync(triggerFile(agentId, slug))
}

export async function listTriggers(agentId: string): Promise<Trigger[]> {
    const root = triggersDir(agentId)
    if (!existsSync(root)) return []
    const entries = await readdir(root, { withFileTypes: true })
    const triggers: Trigger[] = []
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const slug = entry.name.slice(0, -3)
        if (!isSafeSlug(slug)) continue
        triggers.push(toTrigger(slug, await readFile(triggerFile(agentId, slug), 'utf8')))
    }
    return triggers
}

export async function readTrigger(agentId: string, slug: string): Promise<Trigger> {
    if (!isSafeSlug(slug)) throw new Error('invalid trigger slug')
    return toTrigger(slug, await readFile(triggerFile(agentId, slug), 'utf8'))
}

// Every read-modify-write of one trigger file goes through here. A burst of webhooks marks the same
// trigger fired many times at once, and without it one cycle could read the file while another was
// rewriting it, then write back a trigger with no token and no body.
function withTriggerLock<T>(agentId: string, slug: string, fn: () => Promise<T>): Promise<T> {
    return withKeyedLock(`trigger:${agentId}:${slug}`, fn)
}

// A file with no front matter was not written by `serialize`: re-serializing it would turn it into
// an enabled trigger with an empty token and body, which is how a token used to get lost.
async function readTriggerForUpdate(agentId: string, slug: string): Promise<Trigger> {
    if (!isSafeSlug(slug)) throw new Error('invalid trigger slug')
    const raw = await readFile(triggerFile(agentId, slug), 'utf8')
    if (!matter.test(raw)) throw new Error(`trigger ${slug} has no front matter, refusing to rewrite it`)
    return toTrigger(slug, raw)
}

export async function writeTrigger(agentId: string, input: TriggerInput, author?: MessageAuthor): Promise<Trigger> {
    const slug = engineSlug(input.name)
    if (!isSafeSlug(slug)) throw new Error('trigger name must contain at least one letter or digit')
    const { trigger, created } = await withTriggerLock(agentId, slug, async () => {
        const existing = triggerExists(agentId, slug) ? await readTriggerForUpdate(agentId, slug) : null
        const checks: Pick<Trigger, 'verification' | 'unreadableVerification'> = input.verification !== undefined ? { verification: input.verification } : { verification: existing?.verification ?? null, unreadableVerification: existing?.unreadableVerification }
        const enabled = input.enabled ?? existing?.enabled ?? true
        const messages = messagesAfter(input, existing, enabled)
        const next: Trigger = {
            slug,
            name: input.name,
            description: input.description ?? existing?.description ?? '',
            enabled,
            // A trigger without a token answers to no URL, on an engine that does not know `messages` too.
            token: messages ? '' : existing?.token || newTriggerToken(),
            methods: input.methods ?? existing?.methods ?? DEFAULT_METHODS,
            lastFiredAt: existing?.lastFiredAt ?? null,
            fireCount: existing?.fireCount ?? 0,
            // `!== undefined` rather than `??`: null is a value here, the one that says "follow the
            // agent", and coalescing would silently keep the pair the caller just cleared.
            connectionId: input.connectionId !== undefined ? input.connectionId : (existing?.connectionId ?? null),
            provider: input.provider !== undefined ? input.provider : (existing?.provider ?? null),
            model: input.model !== undefined ? input.model : (existing?.model ?? null),
            effort: input.effort !== undefined ? input.effort : (existing?.effort ?? null),
            smartRoute: keptAutomationRoute(input, existing),
            ...checks,
            // Trust only means something once the sender is checked: back to the URL alone, it is dropped.
            trusted: (input.trusted ?? existing?.trusted ?? false) && (checks.verification !== null || checks.unreadableVerification !== undefined),
            deliveryHeader: input.deliveryHeader !== undefined ? input.deliveryHeader : (existing?.deliveryHeader ?? null),
            conversationKey: input.conversationKey !== undefined ? input.conversationKey : (existing?.conversationKey ?? null),
            managedBy: input.managedBy !== undefined ? input.managedBy : (existing?.managedBy ?? null),
            messages,
            body: input.body,
            createdAt: existing?.createdAt || nowIso(),
        }
        await mkdir(triggersDir(agentId), { recursive: true })
        await writeFileAtomic(triggerFile(agentId, slug), serialize(next))
        return { trigger: next, created: !existing }
    })
    triggersChanged()
    if (created) void sendNotification({ event: 'agent.trigger.created', kind: 'info', agentId, message: trigger.name, metadata: { triggerSlug: slug, ...authorMetadata(author) } })
    return trigger
}

export async function rewriteTriggerText(agentId: string, slug: string, rewrite: (text: string) => string): Promise<boolean> {
    if (!triggerExists(agentId, slug)) return false
    return withTriggerLock(agentId, slug, async () => {
        const current = await readTriggerForUpdate(agentId, slug)
        const next: Trigger = { ...current, body: rewrite(current.body), description: rewrite(current.description) }
        if (next.body === current.body && next.description === current.description) return false
        await writeFileAtomic(triggerFile(agentId, slug), serialize(next))
        return true
    })
}

export async function deleteTrigger(agentId: string, slug: string): Promise<void> {
    if (!isSafeSlug(slug)) return
    await rm(triggerFile(agentId, slug), { force: true })
    triggersChanged()
}

export async function rotateTriggerToken(agentId: string, slug: string): Promise<Trigger> {
    return withTriggerLock(agentId, slug, async () => {
        const trigger = await readTriggerForUpdate(agentId, slug)
        if (trigger.messages) throw new Error(`trigger ${slug} has no URL`)
        trigger.token = newTriggerToken()
        await writeFileAtomic(triggerFile(agentId, slug), serialize(trigger))
        return trigger
    })
}

export async function clearTriggerModel(agentId: string, slug: string): Promise<void> {
    if (!triggerExists(agentId, slug)) return
    await withTriggerLock(agentId, slug, async () => {
        const trigger = await readTriggerForUpdate(agentId, slug)
        trigger.connectionId = null
        trigger.provider = null
        trigger.model = null
        await writeFileAtomic(triggerFile(agentId, slug), serialize(trigger))
    })
}

export async function setTriggerModel(agentId: string, slug: string, model: string): Promise<void> {
    if (!triggerExists(agentId, slug)) return
    await withTriggerLock(agentId, slug, async () => {
        const trigger = await readTriggerForUpdate(agentId, slug)
        trigger.model = model
        await writeFileAtomic(triggerFile(agentId, slug), serialize(trigger))
    })
}

// The counterpart of `setScheduleEnabled`, and for the same reason: the file is written at its own
// slug, never at the one `writeTrigger` would re-derive from the name. A trigger switched on without
// a token (one that arrived from an archive) gets one here, so an enabled trigger always has a URL.
export async function setTriggerEnabled(agentId: string, slug: string, enabled: boolean): Promise<void> {
    if (!triggerExists(agentId, slug)) return
    await withTriggerLock(agentId, slug, async () => {
        const trigger = await readTriggerForUpdate(agentId, slug)
        trigger.messages = messagesAfter({ name: trigger.name, body: trigger.body }, trigger, enabled)
        trigger.enabled = enabled
        if (enabled && !trigger.token && !trigger.messages) trigger.token = newTriggerToken()
        await writeFileAtomic(triggerFile(agentId, slug), serialize(trigger))
    })
    triggersChanged()
}

export async function markFired(agentId: string, slug: string, firedAt: string): Promise<void> {
    if (!triggerExists(agentId, slug)) return
    await withTriggerLock(agentId, slug, async () => {
        const trigger = await readTriggerForUpdate(agentId, slug)
        trigger.lastFiredAt = firedAt
        trigger.fireCount += 1
        await writeFileAtomic(triggerFile(agentId, slug), serialize(trigger))
    })
}
