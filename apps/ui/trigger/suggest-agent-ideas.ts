import { task } from '@trigger.dev/sdk/v3'
import { taskLogger as logger } from '@rerun/cloud/tasks'

import type { Database } from '@/app/api/database.types'
import { MAX_STORED_IDEAS, toStoredIdeas, type StoredAgentIdeas } from '@/lib/agent-ideas/stored'
import { suggestAgents } from '@/lib/agent-ideas/suggest'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { toJson } from '@rerun/db/json'

export type SuggestAgentIdeasPayload = { workspaceId: number }

// The agents imagined for a company once its Brain is written, kept for the New agent dialog. Its
// own task rather than the tail of the brain seed: two model calls of up to three minutes each do
// not fit in the seed's budget, and a run that finds nothing must not fail a seed that worked.
export const suggestAgentIdeasTask = task({
    id: 'suggest-agent-ideas',
    maxDuration: 600,
    // A second attempt would pay for the two model calls again to hear the same answer.
    retry: { maxAttempts: 1 },
    run: (payload: SuggestAgentIdeasPayload) => suggestAgentIdeasRun(payload),
})

export async function suggestAgentIdeasRun({ workspaceId }: SuggestAgentIdeasPayload) {
    const supabase = createServiceRoleClient()

    async function write(row: StoredAgentIdeas) {
        const { error } = await supabase
            .from('workspace_onboarding')
            .upsert<Database['public']['Tables']['workspace_onboarding']['Insert']>({ workspace_id: workspaceId, agent_ideas: toJson(row) }, { onConflict: 'workspace_id' })
        if (error) logger.warn('agent ideas: not written', { workspaceId, error: error.message })
    }

    await write({ status: 'running', generatedAt: new Date().toISOString(), ideas: [] })

    const selection = await suggestAgents(supabase, workspaceId, event => {
        if (event.type === 'error') logger.warn('agent ideas: step failed', { workspaceId, step: event.step, error: event.error })
    })
    const ideas = selection ? toStoredIdeas(selection.eligible) : []
    await write({ status: selection ? 'done' : 'failed', generatedAt: new Date().toISOString(), ideas })

    logger.log('agent ideas: done', { workspaceId, stored: ideas.length, cap: MAX_STORED_IDEAS, failed: !selection })
    return { stored: ideas.length }
}
