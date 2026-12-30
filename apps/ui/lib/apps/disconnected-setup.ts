import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'
import { CHAT_ACCESS_COLUMNS } from './whatsapp/chat-access'

type Client = SupabaseClient<Database>

// A number frozen at Linkup stays "connected" and is only fixed by disconnecting it and connecting it
// again, which makes a new connection (RER-734): what held the old one is kept on its row for that.
const disconnectedSetupSchema = z.object({
    // `access` is missing from a setup saved before RER-1062.
    coworkers: z.array(z.object({ agentId: z.string(), wakeOnEvents: z.array(z.string()), access: z.object({ allowed_chats: z.array(z.string()).nullable(), hidden_chats: z.array(z.string()).default([]), wake_keywords: z.array(z.string()), wake_types: z.array(z.string()), read_only: z.boolean() }).optional() })),
    routes: z.array(z.object({ agentId: z.string(), senderNumber: z.string(), senderName: z.string().nullable() })),
    unlistedAgentId: z.string().nullable(),
    ignoreUnlisted: z.boolean(),
    // Missing from a setup saved before RER-1894.
    askBeforePosting: z.boolean().default(false),
})
export type DisconnectedSetup = z.infer<typeof disconnectedSetupSchema>

export async function readSetup(supabase: Client, connectionId: string, connection: { unlisted_agent_id: string | null; ignore_unlisted: boolean; ask_before_posting: boolean }): Promise<DisconnectedSetup | null> {
    const [{ data: bindings }, { data: routes }] = await Promise.all([
        selectMany(supabase, 'app_connection_agents', ['agent_id', 'wake_on_events', ...CHAT_ACCESS_COLUMNS] as const, { connection_id: connectionId }),
        selectMany(supabase, 'app_connection_routes', ['agent_id', 'sender_number', 'sender_name'] as const, { connection_id: connectionId }),
    ])
    if (!bindings?.length) return null
    return {
        coworkers: bindings.map(binding => ({ agentId: binding.agent_id, wakeOnEvents: binding.wake_on_events, access: { allowed_chats: binding.allowed_chats, hidden_chats: binding.hidden_chats, wake_keywords: binding.wake_keywords, wake_types: binding.wake_types, read_only: binding.read_only } })),
        routes: (routes ?? []).map(route => ({ agentId: route.agent_id, senderNumber: route.sender_number, senderName: route.sender_name })),
        unlistedAgentId: connection.unlisted_agent_id,
        ignoreUnlisted: connection.ignore_unlisted,
        askBeforePosting: connection.ask_before_posting,
    }
}

export function parseDisconnectedSetup(value: unknown) {
    return disconnectedSetupSchema.safeParse(value)
}
