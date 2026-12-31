import 'server-only'
import { conversationPinOf, CONVERSATION_PINS_MAX, splitConversationPins, withConversationPin, type ConversationPinInput } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { idChunks } from '@/lib/chat/filed-threads'
import { readConversationPins, type ConversationPinOwner } from '@/lib/chat/workspace-conversations'
import { AppError } from '@/lib/i18n/action-error'
import { selectMany } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']

// An archived conversation keeps its pin, so it comes back in its place once restored: those pins, and
// the ones of what was deleted, only go when they would take the room of a new one.
async function withoutHiddenPins(supabase: Client, pins: string[]): Promise<string[]> {
    const { conversationIds, generalAgentIds } = splitConversationPins(pins)
    const [sessions, agents] = await Promise.all([
        Promise.all(idChunks(conversationIds).map(ids => selectMany(supabase, 'sessions', ['id'] as const, { id: ids, archived_at: { isNull: true } }))),
        generalAgentIds.length > 0 ? selectMany(supabase, 'agents', ['id'] as const, { id: generalAgentIds }) : { data: [], error: null },
    ])
    for (const { error } of [...sessions, agents]) if (error) throw new Error(error.message)
    const shown = new Set([...sessions.flatMap(({ data }) => data ?? []).map(({ id }) => id), ...(agents.data ?? []).map(({ id }) => conversationPinOf({ id, agentId: id, general: true }))])
    return pins.filter(pin => shown.has(pin))
}

export async function setConversationPin(supabase: Client, owner: ConversationPinOwner, input: ConversationPinInput): Promise<string[]> {
    const held = await readConversationPins(supabase, owner)
    const full = input.pinned && !held.includes(input.pin) && held.length >= CONVERSATION_PINS_MAX
    const current = full ? await withoutHiddenPins(supabase, held) : held
    if (full && current.length >= CONVERSATION_PINS_MAX) throw new AppError('conversationPinsFull', { max: CONVERSATION_PINS_MAX })
    const pins = withConversationPin(current, input)
    const { error } = await supabase.from('workspace_members').update<MemberUpdate>({ pinned_conversations: pins }).eq('workspace_id', owner.workspaceId).eq('user_id', owner.userId)
    if (error) throw new Error(error.message)
    return pins
}
