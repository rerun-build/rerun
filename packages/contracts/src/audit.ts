import { z } from 'zod'

// Every action the audit log of a workspace keeps, and the kind each one belongs to.
export const AUDIT_ACTIONS = {
    memberInvited: 'access',
    memberJoined: 'access',
    inviteRevoked: 'access',
    memberRemoved: 'access',
    roleChanged: 'access',
    roleCreated: 'access',
    roleUpdated: 'access',
    roleRenamed: 'access',
    roleDeleted: 'access',
    boxAccessChanged: 'access',
    boxVisibilityChanged: 'access',
    terminalOpened: 'access',
    actionApproved: 'approval',
    actionDenied: 'approval',
    pagePublished: 'publish',
    pageUnpublished: 'publish',
    vaultAppAdded: 'vault',
    vaultAppRemoved: 'vault',
    vaultAccessChanged: 'vault',
    soulChanged: 'soul',
} as const

export type AuditAction = keyof typeof AUDIT_ACTIONS
export type AuditCategory = (typeof AUDIT_ACTIONS)[AuditAction]
export const AUDIT_CATEGORIES: AuditCategory[] = ['access', 'approval', 'publish', 'vault', 'soul']
export const auditActionSchema = z.enum(Object.keys(AUDIT_ACTIONS) as [AuditAction, ...AuditAction[]])

// Where the action came from: the web app, an API key or MCP client, the mobile app, or a coworker's run.
export const AUDIT_SOURCES = ['app', 'api', 'mobile', 'run'] as const
export type AuditSource = (typeof AUDIT_SOURCES)[number]

// What one text of a line keeps: the hub cuts a longer one before it writes, the engine refuses it.
export const AUDIT_TEXT_MAX = 500
const auditText = z.string().max(AUDIT_TEXT_MAX)

// Names and emails are copied at the time of the action: a member who left or a coworker deleted
// since still reads as they were. `apiKey` is a key with no member behind it, named as it was
// created. `rerun` is the Rerun team acting from its back office.
export const auditActorSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('member'), id: z.string().max(64), name: auditText, email: auditText, photo: z.string().nullable().optional() }),
    z.object({ kind: z.literal('coworker'), id: z.string().max(64), name: auditText }),
    z.object({ kind: z.literal('apiKey'), id: z.string().max(64), name: auditText }),
    z.object({ kind: z.literal('rerun') }),
])
export type AuditActor = z.infer<typeof auditActorSchema>

export const auditEventInputSchema = z.object({
    action: auditActionSchema,
    actor: auditActorSchema,
    // What the action touched, as a person reads it: a member's name, a page's title, an app.
    target: auditText,
    before: auditText.nullable().optional(),
    after: auditText.nullable().optional(),
    box: auditText.nullable().optional(),
    source: z.enum(AUDIT_SOURCES),
})
export type AuditEventInput = z.infer<typeof auditEventInputSchema>

export const auditEventSchema = auditEventInputSchema.extend({ id: z.string(), at: z.string() })
export type AuditEvent = z.infer<typeof auditEventSchema>

export const AUDIT_EVENTS_LIMIT = 20_000

// GET /audit/events: the events of [from, to], the latest first.
export const auditEventsQuerySchema = z.object({ from: z.string().datetime(), to: z.string().datetime() })
export const auditEventsResponseSchema = z.object({ events: z.array(auditEventSchema), truncated: z.boolean() })
export type AuditEventsResponse = z.infer<typeof auditEventsResponseSchema>

export const auditCategoryOf = (event: Pick<AuditEvent, 'action'>): AuditCategory => AUDIT_ACTIONS[event.action]
