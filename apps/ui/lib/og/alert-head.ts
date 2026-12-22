import { providerSchema } from '@rerun/contracts'
import { z } from 'zod'

// No 'server-only': the head is drawn by a client component, and its URL is built from Trigger.dev tasks.

// The frame of the head an alert email opens on when no close-up of the board came back, in CSS pixels.
export const ALERT_HEAD_SIZE = { width: 520, height: 180 }

const ALERT_HEAD_STATES = ['signedOut', 'failed', 'approval', 'notice'] as const
export type AlertHeadState = (typeof ALERT_HEAD_STATES)[number]

// An app of the catalogue is named by its slug, so the address carries no word of its own.
export const ALERT_HEAD_APP_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/

// What the head is about: an AI account, an app of the catalogue, or nothing in particular (runs that
// failed, approvals waiting), which shows the state alone.
export const alertHeadSchema = z.object({
    subject: z.union([z.object({ provider: providerSchema }), z.object({ app: z.string().regex(ALERT_HEAD_APP_SLUG) }), z.null()]),
    state: z.enum(ALERT_HEAD_STATES),
})
export type AlertHead = z.infer<typeof alertHeadSchema>
