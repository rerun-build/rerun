'use client'

import type { Database, Tables } from '@/app/api/database.types'
import { onPageShownOrHidden } from '@/lib/desktop-shell/attention'
import { createChannelRecovery } from '@/supabase/channel-recovery'
import { createClient } from '@/supabase/client'
import { realtimeInFilters } from '@rerun/contracts'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useEffect, useRef } from 'react'
import { randomUuid } from '@/lib/random-uuid'

type TableName = keyof Database['public']['Tables']

type EventCallbacks<T extends TableName> = {
    onInsert?: (payload: Tables<T>) => void
    onUpdate?: (payload: Tables<T>, oldRecord: Tables<T>) => void
    onDelete?: (payload: Tables<T>) => void
}

// When Realtime restarts, the channels of every open tab join again at the same moment: their reads
// are spread over this long, so they do not all land on the database in the same second.
const REJOIN_SPREAD_MS = 5000
// A tab brought back to the foreground, or a network that comes back, rejoins its channels too: that
// one is this person's doing, and reads at once.
const RETURN_WINDOW_MS = 10_000

type FilterConfig = { column: string; value: string | number } | { column: string; in: readonly string[] }

// One filter per binding: none for the whole table, several for a list longer than Realtime takes.
function filterStringsOf(filter: FilterConfig | undefined): (string | undefined)[] {
    if (!filter) return [undefined]
    return 'in' in filter ? realtimeInFilters(filter.column, filter.in) : [`${filter.column}=eq.${filter.value}`]
}

type UseRealtimeSubscriptionOptions<T extends TableName> = EventCallbacks<T> & {
    /**
     * Optional filter: a value (`value`) or a list (`in`). Without it, every write of the table is
     * checked for this subscriber.
     */
    filter?: FilterConfig
    /** Enable/disable the subscription (default: true) */
    enabled?: boolean
    /** Unique identifier to avoid channel conflicts between components */
    channelId: string
    /**
     * Called after a (re)subscribe, when the tab returns to the foreground, or when the network comes
     * back. The consumer re-fetches the authoritative rows and reconciles the events missed while
     * the socket was down (the hook stays generic, it does not know what to refetch).
     */
    onResync?: () => void
    /**
     * Whether the first join resyncs too (default: true). Off for a consumer whose rows were read for
     * this page after it subscribed, or handed by the server's render of it: reading them again the
     * moment the channel opens only doubled the reads of every page load.
     */
    resyncOnFirstJoin?: boolean
}

/**
 * Generic hook to listen to realtime changes on a Supabase table
 *
 * @example
 * // Listen to every dialog of a project
 * useRealtimeSubscription("dialogs", {
 *   filter: { column: "project_id", value: projectId },
 *   onInsert: (dialog) => console.log("New dialog:", dialog),
 *   onUpdate: (dialog, old) => console.log("Updated:", old, "->", dialog),
 *   onDelete: (dialog) => console.log("Deleted:", dialog),
 * })
 *
 * @example
 * // Listen to a specific speaker
 * useRealtimeSubscription("speakers", {
 *   filter: { column: "id", value: speakerId },
 *   onUpdate: (speaker) => setSpeaker(speaker),
 * })
 */
export function useRealtimeSubscription<T extends TableName>(table: T, options: UseRealtimeSubscriptionOptions<T>) {
    const { filter, onInsert, onUpdate, onDelete, onResync, enabled = true, channelId, resyncOnFirstJoin = true } = options

    // Refs to avoid needless re-subscriptions when callbacks change
    const callbacksRef = useRef({ onInsert, onUpdate, onDelete, onResync })
    callbacksRef.current = { onInsert, onUpdate, onDelete, onResync }
    const filterKey = filterStringsOf(filter).join('|')

    useEffect(() => {
        if (!enabled) return

        const supabase = createClient()

        const filterStrings = filterStringsOf(filter)

        let disposed = false
        let resyncTimer: ReturnType<typeof setTimeout> | null = null
        let current: RealtimeChannel | null = null
        const recovery = createChannelRecovery(async () => {
            const replaced = current
            if (replaced) await supabase.removeChannel(replaced)
            if (!disposed) current = connect()
        })

        let joinedOnce = false
        let returnedAt = 0
        const scheduleResync = (spreadMs = 0) => {
            if (!callbacksRef.current.onResync) return
            if (resyncTimer) clearTimeout(resyncTimer)
            resyncTimer = setTimeout(() => callbacksRef.current.onResync?.(), 200 + Math.random() * spreadMs)
        }
        const rejoinSpread = () => (Date.now() - returnedAt < RETURN_WINDOW_MS ? 0 : REJOIN_SPREAD_MS)

        const connect = (): RealtimeChannel => {
            // Unique topic per connection: the browser client is a singleton and `channel(topic)` returns the
            // EXISTING channel on collision, a still-joined channel whose `.on()` calls throw ("cannot add
            // callbacks after subscribe"). The postgres_changes filtering is server-side, the topic name plays
            // no part in it.
            const channel = supabase.channel(`${channelId}:${randomUuid()}`)

            // INSERT and UPDATE support filters
            for (const filterString of filterStrings) {
                if (callbacksRef.current.onInsert) {
                    channel.on<Tables<T>>(
                        'postgres_changes',
                        {
                            event: 'INSERT',
                            schema: 'public',
                            table,
                            filter: filterString,
                        },
                        payload => {
                            callbacksRef.current.onInsert?.(payload.new as Tables<T>)
                        }
                    )
                }

                if (callbacksRef.current.onUpdate) {
                    channel.on<Tables<T>>(
                        'postgres_changes',
                        {
                            event: 'UPDATE',
                            schema: 'public',
                            table,
                            filter: filterString,
                        },
                        payload => {
                            callbacksRef.current.onUpdate?.(payload.new as Tables<T>, payload.old as Tables<T>)
                        }
                    )
                }
            }

            // A DELETE cannot be filtered nor checked against row level security: every one of the
            // table, in every workspace, reaches `onDelete` with only its primary key. The caller
            // checks that the row is one it holds before doing anything with it (RER-796).
            if (callbacksRef.current.onDelete) {
                channel.on<Tables<T>>(
                    'postgres_changes',
                    {
                        event: 'DELETE',
                        schema: 'public',
                        table,
                    },
                    payload => {
                        const oldRecord = payload.old as Tables<T>
                        callbacksRef.current.onDelete?.(oldRecord)
                    }
                )
            }

            recovery.watch(channel)
            channel.subscribe(subStatus => {
                if (disposed) return
                if (subStatus === 'SUBSCRIBED') {
                    if (joinedOnce) scheduleResync(rejoinSpread())
                    else if (resyncOnFirstJoin) scheduleResync(0)
                    joinedOnce = true
                }
                recovery.onStatus(channel, subStatus)
            })

            return channel
        }

        current = connect()

        // The desktop app's document stays visible in the tray: the window's own state says when it is
        // shown again, and a tab's visibility in a browser.
        const stopWatchingPage = onPageShownOrHidden(shown => {
            if (!shown) return
            returnedAt = Date.now()
            scheduleResync()
        })
        const onOnline = () => {
            returnedAt = Date.now()
            scheduleResync()
        }
        window.addEventListener('online', onOnline)

        return () => {
            disposed = true
            recovery.dispose()
            if (resyncTimer) clearTimeout(resyncTimer)
            stopWatchingPage()
            window.removeEventListener('online', onOnline)
            if (current) supabase.removeChannel(current)
        }
        // `filterKey` stands for `filter`, a new object at every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [table, filterKey, enabled, channelId, resyncOnFirstJoin])
}
