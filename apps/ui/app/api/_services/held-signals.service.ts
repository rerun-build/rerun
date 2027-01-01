import { requestWorkspaceWake } from '@rerun/cloud/engines'

import type { Database } from '@/app/api/database.types'
import type { SlackEnvelope } from '@/app/api/_services/slack-inbound.service'
import type { TeamsActivity } from '@/lib/apps/teams/events'
import type { TelegramMessage, TelegramUpdate } from '@/lib/apps/telegram/events'
import { createSealer } from '@/lib/crypto/seal'
import type { TriggerFirePayload } from '@/lib/engine/client'
import { triggerKey } from '@/lib/triggers/trigger-key'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMany } from '@/supabase/supabase-helpers'
import { isWorkspaceAsleep } from './workspace-sleep.service'

// What reaches a workspace asleep and cannot be asked to come back later: kept, sealed, until its
// machine is there (held-signals-delivery.service.ts). Whatever was sent wakes it.

export type HeldSignal =
    | { kind: 'trigger'; engineAgentId: string; slug: string; call: TriggerFirePayload }
    | { kind: 'slack'; connectionId: string; envelope: SlackEnvelope }
    | { kind: 'teams'; connectionId: string; activity: TeamsActivity }
    // `album`: the photos sent together, gathered when they came in.
    | { kind: 'telegram'; connectionId: string; update: TelegramUpdate; album: TelegramMessage[] }

// Waking takes a few minutes: more than this is a loop, not a customer.
const MAX_HELD_PER_WORKSPACE = 100

export const heldSignalSealer = createSealer({ info: 'rerun held signals', keyEnv: 'HELD_SIGNALS_KEY' })

/** False when the workspace is awake, and the caller carries on. A signal that could not be kept throws:
 * its sender must not believe it arrived. */
export async function holdWhileAsleep(workspaceId: number, signal: HeldSignal): Promise<boolean> {
    if (!(await isWorkspaceAsleep(workspaceId))) return false
    await holdSignal(workspaceId, signal)
    return true
}

export async function holdSignal(workspaceId: number, signal: HeldSignal): Promise<void> {
    const supabase = createServiceRoleClient()
    const { data: held, error: countError } = await selectCount(supabase, 'workspace_held_signals', { workspace_id: workspaceId })
    if (countError) throw new Error(`Could not count what waits for workspace ${workspaceId}: ${countError.message}`)
    if ((held ?? 0) >= MAX_HELD_PER_WORKSPACE) {
        await requestWorkspaceWake(workspaceId)
        throw new Error(`Workspace ${workspaceId} already has ${held} signals waiting`)
    }
    const { error } = await supabase.from('workspace_held_signals').insert<Database['public']['Tables']['workspace_held_signals']['Insert']>({ workspace_id: workspaceId, kind: signal.kind, sealed: heldSignalSealer.seal(JSON.stringify(signal)) })
    if (error) throw new Error(`Could not keep a signal for workspace ${workspaceId}: ${error.message}`)
    await requestWorkspaceWake(workspaceId)
}

// The engine that checks a webhook's token is away: the addresses that answered when the workspace fell
// asleep stand for it.
export async function answeredBeforeSleep(workspaceId: number, engineAgentId: string, slug: string, token: string): Promise<boolean> {
    const { data } = await selectMany(createServiceRoleClient(), 'workspace_archives', ['trigger_keys'] as const, { workspace_id: workspaceId, trigger_keys: { notNull: true } }, { column: 'created_at', ascending: false }, 1)
    return !!data?.[0]?.trigger_keys?.includes(triggerKey(engineAgentId, slug, token))
}
