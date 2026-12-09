import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { AppError } from '@/lib/i18n/action-error'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { MODEL_PINS_MAX, normalizeModelPins, sameModelChoice, withModelPin, type ModelChoice, type ModelPinInput } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'

type Client = SupabaseClient<Database>
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']

// Always the person signed in, in the workspace they are in: a pin is their own, admin or not.
export type PinOwner = { workspaceId: number; userId: string }

export async function readModelPins(supabase: Client, { workspaceId, userId }: PinOwner): Promise<ModelChoice[]> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_members', ['pinned_models'] as const, { workspace_id: workspaceId, user_id: userId })
    if (error) throw new Error(error.message)
    return normalizeModelPins(data?.pinned_models)
}

// A pin whose connection or model is gone since stays in the list: the pickers skip it, and it shows
// again if the connection comes back.
export async function setModelPin(supabase: Client, owner: PinOwner, input: ModelPinInput): Promise<ModelChoice[]> {
    const current = await readModelPins(supabase, owner)
    if (input.pinned && current.length >= MODEL_PINS_MAX && !current.some(pin => sameModelChoice(pin, input))) throw new AppError('modelPinsFull', { max: MODEL_PINS_MAX })
    const pins = withModelPin(current, input)
    const { error } = await supabase
        .from('workspace_members')
        .update<MemberUpdate>({ pinned_models: toJson(pins) })
        .eq('workspace_id', owner.workspaceId)
        .eq('user_id', owner.userId)
    if (error) throw new Error(error.message)
    return pins
}
