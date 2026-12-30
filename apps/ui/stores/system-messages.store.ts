import type { SystemMessage } from '@rerun/contracts'
import { create } from 'zustand'

import { markSystemMessagesReadAction } from '@/app/api/_actions/system-messages.actions'
import { selectWaitingSystemMessages, systemMessageOf, type SystemMessageRow } from '@/lib/notifications/system-message'
import { createClient } from '@/supabase/client'

type SystemMessagesState = {
    workspaceId: number | null
    userId: string | null
    messages: SystemMessage[]
    /** The one the inbox shows whole. Opening it is not closing it: it waits until its reader does. */
    opened: SystemMessage | null
    hydrate: (workspaceId: number, userId: string) => void
    refresh: () => Promise<void>
    arrive: (row: SystemMessageRow) => SystemMessage | null
    open: (message: SystemMessage | null) => void
    markRead: (ids: string[]) => void
}

export const useSystemMessagesStore = create<SystemMessagesState>()((set, get) => ({
    workspaceId: null,
    userId: null,
    messages: [],
    opened: null,
    hydrate: (workspaceId, userId) => {
        if (get().workspaceId === workspaceId && get().userId === userId) return
        set({ workspaceId, userId, messages: [], opened: null })
        void get().refresh()
    },
    refresh: async () => {
        const { workspaceId, userId } = get()
        if (workspaceId === null || userId === null) return
        const { data } = await selectWaitingSystemMessages(createClient(), workspaceId, userId)
        if (!data || get().workspaceId !== workspaceId) return
        set({ messages: data })
    },
    arrive: row => {
        const { userId } = get()
        const message = userId ? systemMessageOf(row, userId) : null
        if (message) set(state => ({ messages: [message, ...state.messages.filter(other => other.id !== message.id)] }))
        return message
    },
    open: message => set({ opened: message }),
    markRead: ids => {
        if (ids.length === 0) return
        set(state => ({ messages: state.messages.filter(message => !ids.includes(message.id)), opened: state.opened && ids.includes(state.opened.id) ? null : state.opened }))
        void markSystemMessagesReadAction(ids).catch(() => get().refresh())
    },
}))
