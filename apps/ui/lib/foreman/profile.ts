import 'server-only'

import type { Database } from '@/app/api/database.types'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { FOREMAN_DISPLAY_NAME } from '@rerun/contracts'
import { selectAll, selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { toJson } from '@rerun/db/json'
import { ensureForemanAgentRow } from './agent-row'
import type { ForemanAnswers, ForemanInstall, ForemanProfile } from './phase'

// The profile and the date belong to the workspace, not to whoever filled them in: a workspace is
// onboarded once, when it is created, and a member invited later inherits it rather than owing it.

// The answers belong to the workspace: a turn of the Chief of Staff, which has no session, reads and
// writes them with the service role, as the hub does for a signed-in person.
type AnswersScope = Pick<WorkspaceContext, 'supabase'> & { workspace: { id: number } }

export async function readAnswers(ctx: AnswersScope): Promise<ForemanAnswers> {
    const { data } = await selectMaybeSingle(ctx.supabase, 'workspace_onboarding', ['answers'] as const, { workspace_id: ctx.workspace.id })
    const value = data?.answers
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as ForemanAnswers) : {}
}

export async function writeAnswers(ctx: AnswersScope, answers: ForemanAnswers, completed: boolean): Promise<void> {
    const { error } = await ctx.supabase
        .from('workspace_onboarding')
        .upsert<Database['public']['Tables']['workspace_onboarding']['Insert']>({ workspace_id: ctx.workspace.id, answers: toJson(answers), updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' })
    if (error) throw new Error(error.message)
    if (completed) await stampWorkspaceOnboarded(ctx)
}

// Never over an earlier date: the first stamp is the day the workspace was onboarded.
export async function stampWorkspaceOnboarded(ctx: AnswersScope): Promise<void> {
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ onboarded_at: new Date().toISOString() })
        .eq('id', ctx.workspace.id)
        .is('onboarded_at', null)
    if (error) throw new Error(error.message)
}

export async function mergeForeman(ctx: AnswersScope, patch: ForemanProfile): Promise<ForemanAnswers> {
    const answers = await readAnswers(ctx)
    const next: ForemanAnswers = { ...answers, foreman: { ...answers.foreman, ...patch } }
    await writeAnswers(ctx, next, false)
    return next
}

// `null` gives the Chief of Staff back its default name.
// Written on its agent row too, where its notifications, emails and pushes read it.
export async function saveForemanName(ctx: AnswersScope, name: string | null): Promise<void> {
    const answers = await readAnswers(ctx)
    const foreman: ForemanProfile = { ...answers.foreman, name: name ?? undefined }
    if (!name) delete foreman.name
    await writeAnswers(ctx, { ...answers, foreman }, false)
    const agentId = await ensureForemanAgentRow(ctx.supabase, ctx.workspace.id)
    const { error } = await ctx.supabase.from('agents').update<Database['public']['Tables']['agents']['Update']>({ name: name ?? FOREMAN_DISPLAY_NAME }).eq('id', agentId)
    if (error) throw new Error(`Failed to rename the Chief of Staff: ${error.message}`)
}

// The first name lives on the auth user, beside the one Google writes, because that is where every
// other surface reads it from. `full_name` is only filled when nothing holds a name yet, so a
// Google account keeps the full one it arrived with.
export async function saveFirstName(ctx: WorkspaceContext, firstName: string): Promise<void> {
    const metadata = ctx.authUser.user_metadata ?? {}
    const fullName = typeof metadata.full_name === 'string' && metadata.full_name ? metadata.full_name : firstName
    // Supabase merges the keys it is handed into the stored metadata: only what changes is sent, so
    // nothing the token still holds from before is written back over a newer value.
    await ctx.supabase.auth.admin.updateUserById(ctx.userId, { user_metadata: { first_name: firstName, full_name: fullName } })
}

// An organization's template was installed with install instructions for the Chief of Staff: they wait
// in the workspace until it speaks there. Its first words are owed only while nobody of the workspace talks
// to it yet: the chat sends them into an empty conversation, and someone already talking gets the
// instructions with their next message instead. A later template's instructions replace the earlier ones.
export async function handForemanInstall(ctx: AnswersScope, install: Omit<ForemanInstall, 'completedAt'>): Promise<void> {
    const [answers, talking] = await Promise.all([readAnswers(ctx), someoneTalksToTheChiefOfStaff(ctx)])
    const onboarding = talking ? answers.onboarding : { ...answers.onboarding, greetPending: true }
    await writeAnswers(ctx, { ...answers, onboarding, foreman: { ...answers.foreman, setup: { ...install, completedAt: null } } }, false)
}

// The organization's team is no one of the workspace: what it said to the Chief of Staff while checking
// the workspace does not count. Read without creating the Chief of Staff's row.
async function someoneTalksToTheChiefOfStaff(ctx: AnswersScope): Promise<boolean> {
    const [{ data: foreman }, { data: staff }] = await Promise.all([
        selectMaybeSingle(ctx.supabase, 'agents', ['id'] as const, { workspace_id: ctx.workspace.id, kind: 'foreman' }),
        selectAll(ctx.supabase, 'workspace_members', ['user_id'] as const, { workspace_id: ctx.workspace.id, organization_staff: true }),
    ])
    if (!foreman) return false
    const staffIds = (staff ?? []).map(member => member.user_id)
    const { data: count } = await selectCount(ctx.supabase, 'sessions', { agent_id: foreman.id, owner_user_id: staffIds.length > 0 ? { notIn: staffIds } : { notNull: true } })
    return (count ?? 0) > 0
}

export async function completeForemanInstall(ctx: AnswersScope): Promise<boolean> {
    const answers = await readAnswers(ctx)
    const setup = answers.foreman?.setup
    if (!setup || setup.completedAt) return false
    await writeAnswers(ctx, { ...answers, foreman: { ...answers.foreman, setup: { ...setup, completedAt: new Date().toISOString() } } }, false)
    return true
}
