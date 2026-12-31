import { z } from 'zod'
import { providerSchema } from './agent.js'
import { MESSAGES_TRIGGER_MAX_CHATS, messagesChatSchema } from './mac-apps.js'
import { automationRouteSchema } from './model-route.js'
import { reasoningEffortSchema } from './reasoning-effort.js'
import { vaultEnvKeySchema } from './vault.js'

export const triggerMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
export type TriggerMethod = z.infer<typeof triggerMethodSchema>

const headerNameSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'must be a header name')

export const CONVERSATION_KEY_MAX_LENGTH = 200
// `{path}` reads a field of the JSON body (`issue.number`, `pull_requests.0.number`), `|` gives the
// field to read when the first is missing: `{repository.full_name}#{issue.number|pull_request.number}`.
export const conversationKeyTemplateSchema = z
    .string()
    .trim()
    .min(1)
    .max(CONVERSATION_KEY_MAX_LENGTH)
    .refine(template => /\{[^{}]+\}/.test(template), 'must read at least one {field} of the payload')

// How a trigger tells its sender from anyone else holding the URL. `secret` names a variable of the
// coworker's Vault, never a value: the value is read on the box, when the call comes in.
export const triggerVerificationSchema = z.discriminatedUnion('mode', [
    // HMAC-SHA256 of the body as it was sent, hex or base64, after `prefix` (`sha256=`).
    z.object({ mode: z.literal('hmac'), secret: vaultEnvKeySchema, header: headerNameSchema, prefix: z.string().max(40).default('') }),
    // A shared token in a field of the body (JSON or form), taken out of the payload once checked.
    z.object({ mode: z.literal('body-token'), secret: vaultEnvKeySchema, field: z.string().min(1).max(100).default('token') }),
    // A JWT signed RS256 or ES256 in a header (`Bearer ` allowed), checked against the public key the
    // variable holds (PEM, JWK or a pasted JWKS). It must carry `exp` and a single-use `jti`.
    z.object({
        mode: z.literal('jwt'),
        secret: vaultEnvKeySchema,
        header: headerNameSchema.default('Authorization'),
        issuer: z.string().trim().max(200).nullable().default(null),
        audience: z.string().trim().max(200).nullable().default(null),
    }),
])
export type TriggerVerification = z.infer<typeof triggerVerificationSchema>

// A trigger started by the messages a linked Mac receives, not by a URL. `chats`: the conversations that
// start it, whatever they come through; null: any iMessage.
export const messagesTriggerSchema = z.object({
    computerId: z.string().min(1).max(64),
    chats: z.array(messagesChatSchema).min(1).max(MESSAGES_TRIGGER_MAX_CHATS).nullable(),
})
export type MessagesTrigger = z.infer<typeof messagesTriggerSchema>

export const triggerSchema = z.object({
    slug: z.string(),
    name: z.string(),
    description: z.string().default(''),
    enabled: z.boolean().default(true),
    token: z.string(),
    methods: z.array(triggerMethodSchema).default(['POST']),
    lastFiredAt: z.string().nullable(),
    fireCount: z.number().int().nonnegative().default(0),
    connectionId: z.string().nullable(),
    provider: providerSchema.nullable(),
    model: z.string().nullable(),
    // As on a routine: null follows the coworker, and an engine older than the field sends none.
    effort: reasoningEffortSchema.nullable().default(null),
    // Set on Smart routing; null otherwise, and on an engine older than the field.
    smartRoute: automationRouteSchema.nullable().default(null),
    body: z.string().default(''),
    // An engine older than the fields sends none: the trigger checks nothing beyond its URL.
    verification: triggerVerificationSchema.nullable().default(null),
    // The engine sends the block of the file it could not read, so every call is refused; only that
    // it is there travels further. `false` is that answer read a second time.
    unreadableVerification: z.unknown().optional().transform(block => block !== undefined && block !== false),
    // A verified call's own text is not screened for orders planted for the coworker; what it reads
    // through its tools still is. It only counts with a verification, and an engine older than the
    // field sends none: it screens every call.
    trusted: z.boolean().default(false),
    deliveryHeader: z.string().nullable().default(null),
    // Calls whose payload renders the same key run in one conversation; null opens one per call.
    conversationKey: z.string().nullable().default(null),
    // The add-on (`AddonSlug`) whose setting this trigger follows: the setting switches it on and off, never
    // the coworker itself. Null for a trigger someone made; an engine older than the field sends none.
    managedBy: z.string().nullable().optional(),
    // Null for a webhook; an engine without ENGINE_CAPABILITY_MESSAGES_TRIGGER sends none.
    messages: messagesTriggerSchema.nullable().optional(),
    createdAt: z.string(),
})
export type Trigger = z.infer<typeof triggerSchema>

export const triggersListSchema = z.object({ triggers: z.array(triggerSchema) })

export const createTriggerSchema = z.object({
    name: z.string().min(1),
    description: z.string().default(''),
    body: z.string().min(1),
    methods: z.array(triggerMethodSchema).min(1).optional(),
    enabled: z.boolean().optional(),
    connectionId: z.string().nullable().optional(),
    // Null means "whatever the agent runs", which is itself the box default when the agent picked
    // nothing. A routine that names no model follows its agent instead of freezing a pair.
    provider: providerSchema.nullable().default(null),
    model: z.string().nullable().default(null),
    // Left out, a trigger written again under its name keeps the effort it had.
    effort: reasoningEffortSchema.nullable().optional(),
    smartRoute: automationRouteSchema.nullable().optional(),
    verification: triggerVerificationSchema.nullable().optional(),
    trusted: z.boolean().optional(),
    // The header whose value names one delivery: a delivery seen before starts no second run.
    deliveryHeader: headerNameSchema.nullable().optional(),
    conversationKey: conversationKeyTemplateSchema.nullable().optional(),
    managedBy: z.string().min(1).max(40).nullable().optional(),
    messages: messagesTriggerSchema.optional(),
})

// The slug is derived from the name and the public URL is built from the slug, so renaming
// would silently break every caller. The name is fixed at creation.
export const updateTriggerSchema = z.object({
    description: z.string().optional(),
    body: z.string().optional(),
    methods: z.array(triggerMethodSchema).min(1).optional(),
    enabled: z.boolean().optional(),
    connectionId: z.string().nullable().optional(),
    provider: providerSchema.nullable().optional(),
    model: z.string().nullable().optional(),
    effort: reasoningEffortSchema.nullable().optional(),
    smartRoute: automationRouteSchema.nullable().optional(),
    verification: triggerVerificationSchema.nullable().optional(),
    trusted: z.boolean().optional(),
    deliveryHeader: headerNameSchema.nullable().optional(),
    conversationKey: conversationKeyTemplateSchema.nullable().optional(),
    managedBy: z.string().min(1).max(40).nullable().optional(),
    messages: messagesTriggerSchema.optional(),
})

export const triggerHoldReasonSchema = z.enum(['unknown-sender'])
export type TriggerHoldReason = z.infer<typeof triggerHoldReasonSchema>

// What the UI forwards to the engine when the public URL is called. The caller's headers only serve
// the trigger's verification and delivery id: they carry credentials, so they never reach the run.
export const triggerFireSchema = z.object({
    token: z.string().min(1),
    method: triggerMethodSchema,
    query: z.string().default(''),
    contentType: z.string().default(''),
    body: z.string().default(''),
    bodyBytes: z.number().int().nonnegative().default(0),
    // Lowercased names. A hub older than the field sends none, and a trigger that verifies refuses.
    headers: z.record(z.string(), z.string()).default({}),
    // Why the hub asks the call to wait for a person before any model reads it (ENGINE_CAPABILITY_HELD_TRIGGER).
    hold: triggerHoldReasonSchema.optional(),
    // The hub checked the call carries a workspace member's own words (a mail whose domain vouched for
    // its sender, to the coworker's own address): their request, not outside text, so it is not
    // screened. An engine older than the field drops it and screens as before.
    fromMember: z.literal(true).optional(),
    // The run only reads, and asks with a card before it acts (ENGINE_CAPABILITY_READ_ONLY_TRIGGER): a mail
    // to a coworker whose address is set to Strict.
    readOnly: z.literal(true).optional(),
})
export type TriggerFireInput = z.infer<typeof triggerFireSchema>
