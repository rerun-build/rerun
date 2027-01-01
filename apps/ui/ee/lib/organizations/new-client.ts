import { aiDataSchema } from '@rerun/contracts'
import { z } from 'zod'

import { WORKSPACE_NAME_MAX } from '@/lib/naming/workspace-name'

// A client as the console's dialog describes it, before its workspace exists. The first one of an
// organization waits for its card under this shape (`organization_checkout_starts.client`).
export const MAX_CLIENT_INVITES = 20

export const newClientSchema = z.object({
    name: z.string().trim().min(1).max(WORKSPACE_NAME_MAX),
    invites: z.array(z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), role: z.enum(['admin', 'member']) })).max(MAX_CLIENT_INVITES),
    region: z.string().max(40).nullable(),
    aiData: aiDataSchema.nullable(),
    aiProfileId: z.guid().nullable(),
    iconUrl: z.url().max(1000).nullable(),
    // Of the person who creates it: what its workspace writes in.
    locale: z.string().max(20).nullish(),
})

export type NewClient = z.infer<typeof newClientSchema>

// What is left to show once its workspace exists.
export type CreatedClient = { workspaceId: number; name: string; invited: string[]; inviteUrl: string | null; creditFailed: boolean }
