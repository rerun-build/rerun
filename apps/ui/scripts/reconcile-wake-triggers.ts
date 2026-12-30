import { getWorkspaceConnection } from '../app/api/_services/workspace-engine.service'
import { addonTriggersOf, reconcileWakeTriggers } from '../lib/apps/wake-triggers'
import { listTriggers } from '../lib/engine/client'
import { createServiceRoleClient } from '../supabase/serviceRole'
import { selectAll } from '../supabase/supabase-helpers'

// Puts the triggers of every running machine in line with the add-on settings of their coworkers
// (RER-1894): a trigger paused by hand switches its setting off, a deleted one is made again. A coworker
// whose machine is off is settled by the first event it gets, or when its Triggers tab is opened.
// Run it once, from apps/ui, after the hub that keeps the two together is deployed:
//
//   ../engine/node_modules/.bin/tsx --conditions=react-server --env-file=.env scripts/reconcile-wake-triggers.ts            report only
//   ../engine/node_modules/.bin/tsx --conditions=react-server --env-file=.env scripts/reconcile-wake-triggers.ts --apply
//
// Re-runnable: a second run finds nothing to settle.

const apply = process.argv.includes('--apply')

async function main(): Promise<void> {
    const supabase = createServiceRoleClient()
    const { data: bindings, error } = await selectAll(supabase, 'app_connection_agents', ['agent_id', 'trigger_slug'] as const, { trigger_slug: { notNull: true } }, { column: 'agent_id', ascending: true })
    if (error) throw new Error(error.message)
    const { data: agents, error: agentsError } = await selectAll(supabase, 'agents', ['id', 'workspace_id', 'engine_agent_id', 'email_trigger_slug'] as const, {}, { column: 'id', ascending: true })
    if (agentsError) throw new Error(agentsError.message)
    const withEvents = new Set((bindings ?? []).map(binding => binding.agent_id))

    let settled = 0
    let unreached = 0
    for (const agent of agents ?? []) {
        if (!agent.engine_agent_id || (!withEvents.has(agent.id) && !agent.email_trigger_slug)) continue
        const coworker = { id: agent.id, workspace_id: agent.workspace_id, engine_agent_id: agent.engine_agent_id }
        try {
            const conn = await getWorkspaceConnection(agent.workspace_id)
            const live = await listTriggers(conn, agent.engine_agent_id)
            for (const [slug, { on, addon }] of await addonTriggersOf(supabase, agent.id)) {
                const trigger = live.find(candidate => candidate.slug === slug)
                // A mail trigger that is gone is made again by the first mail.
                if (!trigger && addon === 'email') continue
                if (on && !trigger?.enabled) console.log(`workspace ${agent.workspace_id} coworker ${agent.id}: ${slug} ${trigger ? 'paused' : 'missing'}`)
            }
            if (apply && (await reconcileWakeTriggers(supabase, conn, coworker, live))) settled++
        } catch (err) {
            unreached++
            console.warn(`workspace ${agent.workspace_id} coworker ${agent.id}: not reached`, err instanceof Error ? err.message : err)
        }
    }
    console.log(apply ? `${settled} coworker(s) settled, ${unreached} not reached` : `report only, ${unreached} coworker(s) not reached`)
}

void main().catch(err => {
    console.error(err)
    process.exitCode = 1
})
