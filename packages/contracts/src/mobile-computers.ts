import { z } from 'zod'

import { computerAdminSchema } from './remote-admin.js'
import { remoteAccessModeSchema, remoteComputerSettingsPatchSchema, remoteCoworkerApprovalSchema, remoteJobSchema } from './remote-computer.js'

// What the mobile app reads and sets on the linked computers.

// `terminal`: the caller may open one on it now. Left out by the hubs before it.
export const computerSummarySchema = z.object({ id: z.string(), name: z.string(), handle: z.string(), status: z.enum(['online', 'busy', 'paused', 'offline']), terminal: z.boolean().optional() })
export type ComputerSummary = z.infer<typeof computerSummarySchema>

// `canLink`: Computers is open to the caller, who may link one from the desktop app. Left out by
// the hubs before it: read as "only when one is linked". `machineTerminal`: the caller may open a
// terminal on the machine of the workspace itself, said only when asked (`machine=1`), the machine
// being called to know.
export const computersListSchema = z.object({ computers: z.array(computerSummarySchema), canLink: z.boolean().optional(), machineTerminal: z.boolean().optional() })

export const computersListQuerySchema = z.object({ machine: z.literal('1').optional() })

// The approval modes of the coworkers on one computer, which the app sets. `settings` is null while
// the workspace machine does not answer.
export const computerApprovalsSchema = z.object({
    id: z.string(),
    name: z.string(),
    handle: z.string(),
    canManage: z.boolean(),
    settings: z.object({ mode: remoteAccessModeSchema, coworkers: z.array(remoteCoworkerApprovalSchema), askAlways: z.array(z.string()) }).nullable(),
    // Left out by the hubs before it, and for a computer that cannot be steered from elsewhere.
    admin: computerAdminSchema.optional(),
})
export type ComputerApprovals = z.infer<typeof computerApprovalsSchema>

export const computerApprovalsPatchSchema = remoteComputerSettingsPatchSchema.pick({ coworkers: true, askAlways: true })
export type ComputerApprovalsPatch = z.infer<typeof computerApprovalsPatchSchema>

// `computer`: its #handle, as the chat names it.
export const computerJobQuerySchema = z.object({ computer: z.string().min(1).max(100) })

// A job a coworker started on a computer, as its card follows it. `job` is null while nothing could be
// read: the computer is offline, or `gone` with the job.
export const computerJobViewSchema = z.object({ job: remoteJobSchema.pick({ state: true, startedAt: true, endedAt: true }).nullable(), output: z.string(), gone: z.boolean() })
export type ComputerJobView = z.infer<typeof computerJobViewSchema>

// Its ticket opens one terminal, within the minute.
export const terminalSocketSchema = z.object({ socketUrl: z.string() })
