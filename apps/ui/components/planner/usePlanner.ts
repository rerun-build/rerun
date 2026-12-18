import type { Database } from '@/app/api/database.types'
import { useActionRead } from '@/hooks/useActionRead'
import { createClient } from '@/supabase/client'
import { selectAll } from '@/supabase/supabase-helpers'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'
import { useState } from 'react'
import type { Entry, Fields } from './entries'

const COLUMNS = ['id', 'workspace_id', 'kind', 'title', 'body', 'day', 'done', 'assignee_id', 'updated_at'] as const
type Change =
    | { action: 'create'; kind: Entry['kind']; fields: Fields }
    | { action: 'update'; entry: Entry; fields: Partial<Fields> }
    | { action: 'delete'; entry: Entry }

async function load(workspaceId: number) {
    const { data, error } = await selectAll(createClient(), 'planner_entries', COLUMNS, { workspace_id: workspaceId }, { column: 'id' })
    if (error) throw error
    return data ?? []
}

async function write(workspaceId: number, change: Change) {
    const table = createClient().from('planner_entries')
    if (change.action === 'create') {
        const { title, body, day, done, assignee_id } = change.fields
        const { data, error } = await table.insert<Database['public']['Tables']['planner_entries']['Insert']>({ workspace_id: workspaceId, kind: change.kind, title, body, day, done, assignee_id }).select().single()
        if (error) throw error
        return data
    }

    const mutation = change.action === 'delete' ? table.delete() : table.update<Database['public']['Tables']['planner_entries']['Update']>(change.fields)
    const { data, error } = await mutation.match({ workspace_id: workspaceId, id: change.entry.id, updated_at: change.entry.updated_at }).select().maybeSingle()
    if (error) throw error
    return data
}

export function usePlanner(workspaceId: number) {
    const read = useActionRead(String(workspaceId), () => load(workspaceId))
    const [pending, setPending] = useState(false)
    const [failure, setFailure] = useState<'conflict' | 'memberGone' | 'error' | null>(null)

    function receive(entry: Entry) {
        if (entry.workspace_id !== workspaceId) return
        if (read.loading) return read.retry()
        read.update(entries => {
            const previous = entries.find(item => item.id === entry.id)
            if (previous && previous.updated_at >= entry.updated_at) return entries
            return [entry, ...entries.filter(item => item.id !== entry.id)]
        })
    }

    useRealtimeSubscription('planner_entries', {
        channelId: 'planner-' + workspaceId,
        filter: { column: 'workspace_id', value: workspaceId },
        onInsert: receive,
        onUpdate: receive,
        onDelete: row => {
            if (!read.data?.some(entry => entry.id === row.id)) return
            if (read.loading) return read.retry()
            read.update(entries => entries.filter(entry => entry.id !== row.id))
        },
        onResync: read.retry,
    })

    async function commit(change: Change) {
        setPending(true)
        setFailure(null)
        try {
            const saved = await write(workspaceId, change)
            if (!saved) {
                setFailure('conflict')
                read.retry()
                return false
            }
            if (change.action === 'delete') read.update(entries => entries.filter(item => item.id !== saved.id))
            else receive(saved)
            return saved.id
        } catch (error) {
            const missingMember = change.action !== 'delete' && change.fields.assignee_id && error instanceof Object && 'code' in error && error.code === '23503'
            setFailure(missingMember ? 'memberGone' : 'error')
            return false
        } finally {
            setPending(false)
        }
    }

    return { read, commit, pending, failure, clearFailure: () => setFailure(null) }
}

export type Planner = ReturnType<typeof usePlanner>
