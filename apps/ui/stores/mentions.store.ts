import { create } from 'zustand'

import { markMentionsReadAction } from '@/app/api/_actions/mentions.actions'
import { selectWaitingMentions, waitingMentionOf, type MentionRowFields, type WaitingMention } from '@/lib/notifications/mention'
import { createClient } from '@/supabase/client'

type MentionsState = {
    workspaceId: number | null
    userId: string | null
    mentions: WaitingMention[]
    hydrate: (workspaceId: number, userId: string) => void
    refresh: () => Promise<void>
    arrive: (row: MentionRowFields) => WaitingMention | null
    markRead: (ids: string[]) => void
    readConversation: (conversationId: string) => void
}

export const useMentionsStore = create<MentionsState>()((set, get) => ({
    workspaceId: null,
    userId: null,
    mentions: [],
    hydrate: (workspaceId, userId) => {
        if (get().workspaceId === workspaceId && get().userId === userId) return
        set({ workspaceId, userId, mentions: [] })
        void get().refresh()
    },
    refresh: async () => {
        const { workspaceId, userId } = get()
        if (workspaceId === null || userId === null) return
        const { data } = await selectWaitingMentions(createClient(), workspaceId, userId)
        if (!data || get().workspaceId !== workspaceId) return
        set({ mentions: data })
    },
    arrive: row => {
        const { userId } = get()
        const mention = userId ? waitingMentionOf(row, userId) : null
        if (mention) set(state => ({ mentions: [mention, ...state.mentions.filter(other => other.id !== mention.id)] }))
        return mention
    },
    markRead: ids => {
        if (ids.length === 0) return
        set(state => ({ mentions: state.mentions.filter(mention => !ids.includes(mention.id)) }))
        void markMentionsReadAction({ ids }).catch(() => get().refresh())
    },
    // Opening the conversation is reading what the teammate mentioned you for.
    readConversation: conversationId => {
        const ids = get().mentions.filter(mention => mention.conversationId === conversationId).map(mention => mention.id)
        get().markRead(ids)
    },
}))
