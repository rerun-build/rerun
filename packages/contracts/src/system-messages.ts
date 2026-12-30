import { z } from 'zod'

// The screens the button of a system message opens. A client older than one of them shows no button.
export const SYSTEM_DESTINATIONS = ['ai_providers', 'vault', 'billing', 'whats_new', 'link'] as const
export type SystemDestination = (typeof SYSTEM_DESTINATIONS)[number]

// `destination` stays a plain string, so a screen added later never breaks a build that does not know it.
export const systemMessageActionSchema = z.object({
    label: z.string(),
    destination: z.string(),
    // The https address a `link` opens, null for a screen of the app.
    url: z.string().nullable(),
})
export type SystemMessageAction = z.infer<typeof systemMessageActionSchema>

// A message of the team behind the app, waiting in the reader's inbox until they close it or act on it.
export const systemMessageSchema = z.object({
    id: z.string(),
    title: z.string(),
    message: z.string(),
    action: systemMessageActionSchema.nullable(),
    createdAt: z.string(),
})
export type SystemMessage = z.infer<typeof systemMessageSchema>

// Who signs them, in every app.
export const SYSTEM_SENDER_NAME = 'Rerun'

// The id an inbox row of a system message carries, which « Mark as read » sends back with the conversations.
export const SYSTEM_ROW_PREFIX = 'system:'

// The action a client can carry out: a screen it knows, or a secure address.
export function systemActionOf(action: SystemMessageAction | null): (SystemMessageAction & { destination: SystemDestination }) | null {
    const destination = SYSTEM_DESTINATIONS.find(known => known === action?.destination)
    if (!action || !destination) return null
    if (destination === 'link' && !action.url?.startsWith('https://')) return null
    return { ...action, destination }
}
