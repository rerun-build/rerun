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
    /** Filtre optionnel : une valeur (`value`) ou une liste (`in`). Sans lui, chaque écriture de la table est vérifiée pour cet abonné. */
    filter?: FilterConfig
    /** Activer/désactiver la subscription (default: true) */
    enabled?: boolean
    /** Identifiant unique pour éviter les conflits de channels entre composants */
    channelId: string
    /**
     * Appelé après un (re)subscribe, au retour de l'onglet au premier plan, ou au retour réseau.
     * Le consommateur re-fetch les lignes autoritatives et réconcilie les événements manqués
     * pendant que le socket était coupé (le hook reste générique, il ne sait pas quoi refetch).
     */
    onResync?: () => void
}

/**
 * Hook générique pour écouter les changements en temps réel sur une table Supabase
 *
 * @example
 * // Écouter tous les dialogs d'un projet
 * useRealtimeSubscription("dialogs", {
 *   filter: { column: "project_id", value: projectId },
 *   onInsert: (dialog) => console.log("New dialog:", dialog),
 *   onUpdate: (dialog, old) => console.log("Updated:", old, "->", dialog),
 *   onDelete: (dialog) => console.log("Deleted:", dialog),
 * })
 *
 * @example
 * // Écouter un speaker spécifique
 * useRealtimeSubscription("speakers", {
 *   filter: { column: "id", value: speakerId },
 *   onUpdate: (speaker) => setSpeaker(speaker),
 * })
 */
export function useRealtimeSubscription<T extends TableName>(table: T, options: UseRealtimeSubscriptionOptions<T>) {
    const { filter, onInsert, onUpdate, onDelete, onResync, enabled = true, channelId } = options

    // Refs pour éviter les re-subscriptions inutiles quand les callbacks changent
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
            // Topic unique par connexion : le client browser est un singleton et `channel(topic)`
            // rend le canal EXISTANT sur collision — un canal encore joint dont les `.on()`
            // throwent ("cannot add callbacks after subscribe"). Le filtrage postgres_changes est
            // server-side, le nom du topic n'y joue aucun rôle.
            const channel = supabase.channel(`${channelId}:${randomUuid()}`)

            // INSERT et UPDATE supportent les filtres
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
                    scheduleResync(joinedOnce ? rejoinSpread() : 0)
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
    }, [table, filterKey, enabled, channelId])
}
