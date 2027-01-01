import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { DEFAULT_SERVICE_URL, readChannels, type TeamsChannel } from './connector'
import { chatIdOf, type TeamsActivity } from './events'
import type { BotCredentials } from './tokens'

type Client = SupabaseClient<Database>
type ChatInsert = Database['public']['Tables']['app_connection_chats']['Insert']
type ChatUpdate = Database['public']['Tables']['app_connection_chats']['Update']

// Where a coworker's bot was written to or added: its chats, its group chats, its teams, each with the
// regional address Teams answers at. A team also keeps its id in the organization's directory, which reading
// its channels takes.

type Place = { kind: 'private' | 'group' | 'team'; chatId: string; name: string | null; directoryId: string | null }

const UNNAMED: Record<Place['kind'], string> = { private: 'A person', group: 'A group chat', team: 'A team' }

function placeOf({ conversation, channelData, from }: TeamsActivity): Place | null {
    const team = channelData?.team
    if (team?.id) return { kind: 'team', chatId: team.id, name: team.name || null, directoryId: team.aadGroupId ?? null }
    if (!conversation?.id) return null
    const isPrivate = conversation.conversationType === 'personal'
    return { kind: isPrivate ? 'private' : 'group', chatId: chatIdOf(conversation.id), name: isPrivate ? from?.name || null : null, directoryId: null }
}

export async function rememberPlace(supabase: Client, connectionId: string, activity: TeamsActivity, now: Date): Promise<void> {
    const place = placeOf(activity)
    if (!place || !activity.serviceUrl) return
    // A message does not always name its team: what an earlier one said is kept.
    const { data: known } = await selectMaybeSingle(supabase, 'app_connection_chats', ['title', 'directory_id'] as const, { connection_id: connectionId, chat_id: place.chatId, topic_id: 0 })
    const { error } = await supabase.from('app_connection_chats').upsert<ChatInsert>(
        {
            connection_id: connectionId,
            chat_id: place.chatId,
            topic_id: 0,
            kind: place.kind,
            title: (place.name ?? known?.title ?? UNNAMED[place.kind]).slice(0, 200),
            directory_id: place.directoryId ?? known?.directory_id ?? null,
            service_url: activity.serviceUrl,
            left_at: null,
            last_message_at: now.toISOString(),
        },
        { onConflict: 'connection_id,chat_id,topic_id' },
    )
    if (error) throw new Error(error.message)
}

export async function forgetPlace(supabase: Client, connectionId: string, activity: TeamsActivity, now: Date): Promise<void> {
    const place = placeOf(activity)
    if (!place) return
    const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ left_at: now.toISOString() }).eq('connection_id', connectionId).eq('chat_id', place.chatId)
    if (error) throw new Error(error.message)
}

type TeamsTeam = { id: string; name: string; serviceUrl: string; directoryId: string | null }

export async function teamsOf(supabase: Client, connectionId: string): Promise<TeamsTeam[]> {
    const { data, error } = await selectMany(supabase, 'app_connection_chats', ['chat_id', 'title', 'service_url', 'directory_id'] as const, { connection_id: connectionId, kind: 'team', left_at: { isNull: true } }, { column: 'title', ascending: true })
    if (error) throw new Error(`Failed to read the teams of ${connectionId}: ${error.message}`)
    return (data ?? []).map(row => ({ id: row.chat_id, name: row.title, serviceUrl: row.service_url ?? DEFAULT_SERVICE_URL, directoryId: row.directory_id }))
}

export type TeamsPlace = { team: TeamsTeam; channel: TeamsChannel }

export const placeName = ({ team, channel }: TeamsPlace): string => `${team.name} > ${channel.name}`

/** The channels of every team the coworker was added to, asked of Teams. */
export async function channelsOf(supabase: Client, connectionId: string, bot: BotCredentials): Promise<TeamsPlace[]> {
    const teams = await teamsOf(supabase, connectionId)
    const read = await Promise.all(teams.map(async team => (await readChannels({ bot, serviceUrl: team.serviceUrl }, team.id)).map(channel => ({ team, channel }))))
    return read.flat()
}

// The address of the organization's region, the same wherever the coworker writes.
export async function serviceUrlOf(supabase: Client, connectionId: string): Promise<string> {
    const { data } = await selectMany(supabase, 'app_connection_chats', ['service_url'] as const, { connection_id: connectionId, service_url: { notNull: true } }, { column: 'last_message_at', ascending: false }, 1)
    return data?.[0]?.service_url ?? DEFAULT_SERVICE_URL
}
