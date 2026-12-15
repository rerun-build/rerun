'use server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { markGettingStarted, restoreGettingStarted, skipGettingStartedStep } from '@/app/api/_services/getting-started.service'
import { GETTING_STARTED_STEPS, type GettingStartedStepId } from '@/lib/onboarding/getting-started'

export async function dismissGettingStartedAction(): Promise<void> {
    const ctx = await requireWorkspaceContext()
    await markGettingStarted(ctx.supabase, ctx.workspace.id, ['dismissed'])
}

export async function restoreGettingStartedAction(): Promise<void> {
    const ctx = await requireWorkspaceContext()
    await restoreGettingStarted(ctx.supabase, ctx.workspace.id)
}

export async function skipGettingStartedStepAction(step: GettingStartedStepId): Promise<void> {
    if (!GETTING_STARTED_STEPS.some(candidate => candidate.id === step && candidate.skippable)) throw new Error('This step cannot be skipped')
    const ctx = await requireWorkspaceContext()
    await skipGettingStartedStep(ctx.supabase, ctx.workspace.id, step)
}
