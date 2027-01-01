import { z } from 'zod'

import { agentDetailSchema } from './agent.js'
import { brandWordmarkSchema } from './brand.js'
import { coworkerLookSchema } from './coworker-look.js'
import type { MachineBackup, MachineResources, MachineRestartState, MachineTransitionView, MachineUpdate } from './health.js'
import { workspaceFeaturesSchema } from './workspace-features.js'

// A member of the workspace. Admins run it (billing, members, keys, AI providers).
export const workspaceRoleSchema = z.enum(['admin', 'member'])
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>

export const workspaceSummarySchema = z.object({
    id: z.number(),
    name: z.string().nullable(),
    iconUrl: z.string().nullable(),
    plan: z.string(),
    // A subscription in force, a trial included: without one the workspace has no machine to run coworkers.
    subscribed: z.boolean(),
    // The caller's role in it. Absent from a server older than roles, where every member ran the
    // workspace.
    role: workspaceRoleSchema.optional(),
    // The role the caller holds (`role` above reads any role but Admin as `member`): its id, its name
    // where someone wrote one (null for Admin and for a default role, which the app names), and the
    // permissions it grants before the organization's switches (`features`), as keys of
    // PERMISSION_KEYS. Strings, not an enum: a key this build does not know is skipped. Absent from a
    // server older than roles made of permissions, and from the list of workspaces.
    roleId: z.string().optional(),
    roleName: z.string().nullable().optional(),
    permissions: z.array(z.string()).optional(),
    // Whether a member uses every Box open to the workspace or only the ones named to them. Absent
    // from a server older than access by Box.
    boxScope: z.enum(['all', 'assigned']).optional(),
    // What the organization that runs the workspace leaves its client, where one does. Absent
    // elsewhere, and from a server older than these settings: every feature is open.
    features: workspaceFeaturesSchema.optional(),
    // Whether the workspace has a Chief of Staff: an organization's once it gave one. Absent from a server
    // older than this, and from the list of workspaces: it has one.
    chiefOfStaff: z.boolean().optional(),
    // The organization that runs the workspace: the name the app gives the product there, the address
    // that takes the questions, and its own legal pages (null where it has none, never Rerun's). Absent
    // for Rerun's own, from the list of workspaces, and from a server older than this. `wordmark`: its full
    // logo for light and dark pages, worn in place of the workspace's icon and name; absent from a server
    // older than it.
    brand: z.object({ name: z.string(), supportEmail: z.string().nullable(), privacyUrl: z.string().nullable(), termsUrl: z.string().nullable(), wordmark: brandWordmarkSchema.optional() }).optional(),
    // How many coworkers the caller sees in it. Only in the list of workspaces, and absent from a server
    // older than this.
    coworkerCount: z.number().int().optional(),
})
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>

// Who sees a Box: every member of the workspace, or only the people named on it.
export const boxVisibilitySchema = z.enum(['workspace', 'restricted'])

// The caller's level on a Box and on every coworker in it: `use` talks to them, `manage` changes
// what they are. A Box the caller cannot reach is never sent. Absent from an older server, where
// every member managed every Box.
export const boxAccessSchema = z.enum(['use', 'manage'])
export type BoxAccessLevel = z.infer<typeof boxAccessSchema>

export const boxSchema = z.object({
    id: z.string(),
    name: z.string().nullable(),
    createdAt: z.string().nullable(),
    // Runs on an instance Rerun provisioned, as opposed to an engine the workspace hosts itself.
    managed: z.boolean(),
    visibility: boxVisibilitySchema.optional(),
    access: boxAccessSchema.optional(),
})
export type Box = z.infer<typeof boxSchema>

export const agentStatusSchema = z.enum(['idle', 'working', 'error', 'waiting_human', 'offline'])
export type AgentStatus = z.infer<typeof agentStatusSchema>

export const boardAgentSchema = z.object({
    id: z.string(),
    name: z.string(),
    handle: z.string().nullable(),
    description: z.string().nullable(),
    templateId: z.string().nullable(),
    status: agentStatusSchema,
    workspaceId: z.number(),
    spaceId: z.string(),
    disabledAt: z.string().nullable(),
    disabledReason: z.string().nullable(),
    // The look it was given, null when its buddy keeps the one hashed from its id. Optional: a
    // server older than the field sends none.
    look: coworkerLookSchema.nullable().optional(),
    // The caller's level on the coworker's Box.
    access: boxAccessSchema.optional(),
})
export type BoardAgent = z.infer<typeof boardAgentSchema>

// What each engine answered for its agents on the last poll. `unconfigured` is an agent whose Box
// has no engine behind it yet.
export const agentHealthSchema = z.record(z.string(), z.union([agentStatusSchema, z.literal('unconfigured')]))

// "Live" link between two agents: a call in progress (call_agent) from `source` to `target`.
// Derived in real time from the engine's runs/sessions (see checkAllAgentsHealth).
export type AgentCallLink = {
    source: string
    target: string
}

// The board poll of the web app: the live status of every coworker the caller reaches, and its machine.
export type AgentHealthResult = {
    statuses: Record<string, AgentStatus | 'unconfigured'>
    // In-flight agent-to-agent calls (call_agent). source/target are Supabase ids.
    links: AgentCallLink[]
    // The Boxes the caller reaches right now: the board drops one it still draws that is not listed,
    // its access having been taken away since it loaded.
    spaceIds: string[]
    // What the machine has left (the engine's sample), whether its host sees it saturated while the
    // engine does not answer, and otherwise what stopped it (an update, a restart) and when it comes
    // back, the backup it is sending meanwhile, the newer engine it could run, the restart
    // someone asked for, and whether the Chief of Staff works, whoever it works for. Absent while the machine is off or archived.
    machine?: { resources: MachineResources | null; saturated: boolean; transition: MachineTransitionView | null; backup: MachineBackup | null; update: MachineUpdate | null; restart: MachineRestartState | null; foremanWorking: boolean }
}

// `agents.disabled_reason` when the plan had no slot for it (null is an older row of that same cause).
export const PLAN_LIMIT_REASON = 'plan_limit'

export function isPlanLimitedReason(disabledReason: string | null): boolean {
    return disabledReason === null || disabledReason === PLAN_LIMIT_REASON
}

export const agentViewSchema = z.object({
    agent: boardAgentSchema,
    // Null for a switched-off agent: nothing on its Box answers for it.
    detail: agentDetailSchema.nullable(),
    // Always false since template content is no longer sealed; kept because shipped mobile builds
    // parse it as a required field.
    locked: z.boolean(),
    // Why its latest conversation in error failed, in the provider's own words, null when none is.
    // Optional: a server older than the field sends none.
    lastError: z.object({ message: z.string(), conversationId: z.string() }).nullable().optional(),
})
export type AgentView = z.infer<typeof agentViewSchema>

// What a mail to a coworker's address may do: `open`, the members and the listed addresses wake it;
// `strict`, only the listed addresses, in a run that reads and asks before it acts; `off`, nothing.
export const COWORKER_MAIL_LEVELS = ['open', 'strict', 'off'] as const
export const coworkerMailLevelSchema = z.enum(COWORKER_MAIL_LEVELS)
export type CoworkerMailLevel = z.infer<typeof coworkerMailLevelSchema>

export function isCoworkerMailLevel(value: unknown): value is CoworkerMailLevel {
    return COWORKER_MAIL_LEVELS.includes(value as CoworkerMailLevel)
}

// A coworker's own email address, read apart from its sheet so the Chief of Staff, who sits in no Box,
// has one too. Null when the install sends no mail. `level`, `workspaceReceives` and `canManage`:
// optional, a server older than them sends none.
export const coworkerEmailViewSchema = z.object({
    address: z.string().nullable(),
    level: coworkerMailLevelSchema.optional(),
    // The workspace's admin left its coworkers' mail on.
    workspaceReceives: z.boolean().optional(),
    // The member may change the level and the address.
    canManage: z.boolean().optional(),
})
export type CoworkerEmailView = z.infer<typeof coworkerEmailViewSchema>

export const coworkerEmailLevelPatchSchema = z.object({ level: coworkerMailLevelSchema })
export type CoworkerEmailLevelPatch = z.infer<typeof coworkerEmailLevelPatchSchema>
