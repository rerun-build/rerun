import type { Database } from '@/app/api/database.types'
import { translated } from '@/lib/i18n/toast-text'
import { BOARD_NOTE_COLUMNS, type BoardNote, upsertNote } from '@/lib/board/notes'
import { randomUuid } from '@/lib/random-uuid'
import { createClient } from '@/supabase/client'
import { selectMany } from '@/supabase/supabase-helpers'
import { toast } from 'sonner'
import { create } from 'zustand'

type NoteUpdate = Database['public']['Tables']['board_notes']['Update']

type BoardNotesState = {
    workspaceId: number | null
    notes: BoardNote[]
    addRequest: number
    load: (workspaceId: number) => Promise<void>
    requestNote: () => void
    addNote: (position: { x: number; y: number }) => Promise<void>
    updateNote: (id: string, patch: Pick<NoteUpdate, 'body' | 'x' | 'y'>) => Promise<void>
    removeNote: (id: string) => Promise<void>
    _onRemoteUpsert: (note: BoardNote) => void
    _onRemoteDelete: (id: string) => void
}

export const useBoardNotesStore = create<BoardNotesState>((set, get) => ({
    workspaceId: null,
    notes: [],
    addRequest: 0,

    load: async workspaceId => {
        if (get().workspaceId !== workspaceId) set({ workspaceId, notes: [] })
        const { data } = await selectMany(createClient(), 'board_notes', BOARD_NOTE_COLUMNS, { workspace_id: workspaceId })
        if (get().workspaceId !== workspaceId) return
        set({ notes: data ?? [] })
    },

    requestNote: () => set(state => ({ addRequest: state.addRequest + 1 })),

    addNote: async ({ x, y }) => {
        const workspaceId = get().workspaceId
        if (workspaceId === null) return
        const note: BoardNote = { id: randomUuid(), body: '', x, y, updated_at: new Date().toISOString() }
        set(state => ({ notes: [...state.notes, note] }))
        const { error } = await createClient()
            .from('board_notes')
            .insert<Database['public']['Tables']['board_notes']['Insert']>({ id: note.id, workspace_id: workspaceId, body: '', x, y })
        if (error) {
            set(state => ({ notes: state.notes.filter(existing => existing.id !== note.id) }))
            toast.error(translated('builder.notes.addFailed'))
        }
    },

    updateNote: async (id, patch) => {
        const previous = get().notes.find(note => note.id === id)
        if (!previous) return
        set(state => ({ notes: state.notes.map(note => (note.id === id ? { ...note, ...patch, updated_at: new Date().toISOString() } : note)) }))
        const { error } = await createClient().from('board_notes').update<NoteUpdate>(patch).eq('id', id)
        if (error) {
            set(state => ({ notes: state.notes.map(note => (note.id === id ? previous : note)) }))
            toast.error(translated('builder.notes.saveFailed'))
        }
    },

    removeNote: async id => {
        const previous = get().notes
        set({ notes: previous.filter(note => note.id !== id) })
        const { error } = await createClient().from('board_notes').delete().eq('id', id)
        if (error) {
            set({ notes: previous })
            toast.error(translated('builder.notes.deleteFailed'))
        }
    },

    _onRemoteUpsert: note => set(state => ({ notes: upsertNote(state.notes, note) })),

    _onRemoteDelete: id => set(state => ({ notes: state.notes.filter(note => note.id !== id) })),
}))
