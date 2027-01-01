import { DAY_MS } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { CHANNEL_CONNECTION_COLUMNS } from '@/lib/apps/types'
import { EngineUnreachableError, fireTrigger } from '@/lib/engine/client'
import { emitTriggerReceived } from '@/lib/triggers/received'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { heldSignalSealer, type HeldSignal } from './held-signals.service'
import { handleSlackEvent } from './slack-inbound.service'
import { handleTeamsActivity } from './teams-inbound.service'
import { handleTelegramUpdate } from './telegram-inbound.service'
import { getWorkspaceConnection } from './workspace-engine.service'
import { isWorkspaceAsleep } from './workspace-sleep.service'

type Client = ReturnType<typeof createServiceRoleClient>
type HeldUpdate = Database['public']['Tables']['workspace_held_signals']['Update']

const MAX_ATTEMPTS = 5
const KEPT_MS = 7 * DAY_MS
// Longer than one delivery takes: past it, the hub that had claimed the signal is gone.
const CLAIM_MS = 5 * 60_000
// A machine just back is slow to answer: nobody waits on the other end, unlike a live webhook.
const FIRE_TIMEOUT_MS = 60_000

// The machine took the call and never said what came of it: sent again, its run could happen twice.
function wasTaken(err: unknown): boolean {
    return err instanceof EngineUnreachableError && err.cause instanceof Error && err.cause.name === 'TimeoutError'
}

async function deliver(supabase: Client, workspaceId: number, signal: HeldSignal): Promise<void> {
    if (signal.kind === 'trigger') {
        const { engineAgentId, slug, call } = signal
        const outcome = await fireTrigger(await getWorkspaceConnection(workspaceId), engineAgentId, slug, call, AbortSignal.timeout(FIRE_TIMEOUT_MS))
        if (outcome.fired) return emitTriggerReceived({ workspaceId, engineAgentId, slug, method: call.method, bodyBytes: call.bodyBytes, outcome })
        // Refused, held for a person or already taken in: the engine has answered.
        if (outcome.status >= 500) throw new Error(`the engine answered ${outcome.status}`)
        return
    }
    if (signal.kind === 'slack') {
        const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', CHANNEL_CONNECTION_COLUMNS, { id: signal.connectionId, workspace_id: workspaceId })
        if (connection) await handleSlackEvent(supabase, connection, signal.envelope)
        return
    }
    const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', [...CHANNEL_CONNECTION_COLUMNS, 'connected_by'] as const, { id: signal.connectionId, workspace_id: workspaceId })
    if (!connection) return
    if (signal.kind === 'teams') return handleTeamsActivity(supabase, connection, signal.activity)
    await handleTelegramUpdate(supabase, connection, signal.update, { album: signal.album })
}

// One hub at a time: the restore and the sweep may both ask for the same workspace.
async function claim(supabase: Client, id: string, attempts: number): Promise<boolean> {
    const now = Date.now()
    const { data, error } = await supabase
        .from('workspace_held_signals')
        .update<HeldUpdate>({ claimed_at: new Date(now).toISOString(), attempts: attempts + 1 })
        .eq('id', id)
        .eq('attempts', attempts)
        .or(`claimed_at.is.null,claimed_at.lt.${new Date(now - CLAIM_MS).toISOString()}`)
        .select('id')
    if (error) throw new Error(`Could not claim held signal ${id}: ${error.message}`)
    return !!data?.length
}

async function drop(supabase: Client, id: string): Promise<void> {
    const { error } = await supabase.from('workspace_held_signals').delete().eq('id', id)
    if (error) console.error('[held-signals] a signal dealt with is still there', id, error.message)
}

/**
 * Delivers, in the order they came, what waited for a workspace that has its machine back. One that
 * fails stays for the next call, a few times and for a week at most.
 */
export async function deliverHeldSignals(workspaceId: number): Promise<void> {
    if (await isWorkspaceAsleep(workspaceId)) return
    const supabase = createServiceRoleClient()
    const { data: held, error } = await selectMany(supabase, 'workspace_held_signals', ['id', 'sealed', 'attempts', 'created_at'] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    if (error) throw new Error(`Could not read what waits for workspace ${workspaceId}: ${error.message}`)

    for (const row of held ?? []) {
        if (row.attempts >= MAX_ATTEMPTS || Date.now() - Date.parse(row.created_at) > KEPT_MS) {
            console.error('[held-signals] a signal was never delivered, given up', { workspaceId, id: row.id, attempts: row.attempts })
            await drop(supabase, row.id)
            continue
        }
        if (!(await claim(supabase, row.id, row.attempts))) continue
        try {
            await deliver(supabase, workspaceId, JSON.parse(heldSignalSealer.open(row.sealed)) as HeldSignal)
        } catch (err) {
            if (wasTaken(err)) {
                console.error('[held-signals] a signal was sent without an answer, not sent again', { workspaceId, id: row.id })
                await drop(supabase, row.id)
                continue
            }
            console.error('[held-signals] a signal was not delivered, it stays', { workspaceId, id: row.id }, err instanceof Error ? err.message : err)
            continue
        }
        await drop(supabase, row.id)
    }
}
