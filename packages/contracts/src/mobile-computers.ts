import { z } from 'zod'

import { computerAdminSchema } from './remote-admin.js'
import { remoteAccessModeSchema, remoteComputerSettingsPatchSchema, remoteCoworkerApprovalSchema } from './remote-computer.js'

// What the mobile app reads and sets on the linked computers.

export const computerSummarySchema = z.object({ id: z.string(), name: z.string(), handle: z.string(), status: z.enum(['online', 'busy', 'paused', 'offline']) })
export type ComputerSummary = z.infer<typeof computerSummarySchema>

// `canLink`: Computers is open to the caller, who may link one from the desktop app. Left out by
// the hubs before it: read as "only when one is linked".
export const computersListSchema = z.object({ computers: z.array(computerSummarySchema), canLink: z.boolean().optional() })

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
