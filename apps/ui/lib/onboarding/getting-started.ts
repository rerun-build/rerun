// The five things a workspace does before it runs on its own, and the phone number of the account
// looking at the list. A step with a `panel` opens that settings dialog when clicked, the
// payment method opens its card form, the phone the account dialog, and any other hands its
// `prompt` to the Foreman, who walks them through.

import { isPhoneStepDone, PHONE_ENABLED, type PhoneStatus } from '@rerun/cloud/phone'
import type { WorkspaceDialogPanel } from '@/lib/settings/panels'
import { BILLING_ENABLED } from '@rerun/cloud/billing'

export const GETTING_STARTED_REWARD_DAYS = 3

export type GettingStartedStep = {
    id: 'phone' | 'first_agent' | 'ai_provider' | 'invite' | 'schedule' | 'payment_method'
    prompt?: string
    panel?: WorkspaceDialogPanel
    // Catalog provider ids, drawn with ProviderIcon.
    providers?: readonly string[]
    // Can be passed and counted as done: inviting nobody is a fine answer for someone who works alone.
    skippable?: boolean
}

export type GettingStartedStepId = GettingStartedStep['id']

// `phone` is null where no number is ever asked (a self-hosted install, a workspace an organization
// runs) and while it is not read yet, `payment_method` where an organization pays for the workspace:
// the step is not in its list.
export type GettingStartedProgress = Record<Exclude<GettingStartedStepId, 'phone' | 'payment_method'>, boolean> & { phone: boolean | null; payment_method: boolean | null }

// `null` when there is nothing to win: only a trial can be extended.
export type GettingStartedReward = 'available' | 'granted' | null

export type GettingStartedState = { progress: GettingStartedProgress; reward: GettingStartedReward }

export const GETTING_STARTED_STEPS: readonly GettingStartedStep[] = [
    { id: 'phone' },
    {
        id: 'first_agent',
        prompt: 'Help me create my first coworker',
    },
    {
        id: 'ai_provider',
        prompt: 'Help me connect my Claude, ChatGPT, SuperGrok or Google AI subscription, or an API key',
        panel: 'ai_providers',
        providers: ['anthropic', 'openai', 'grok', 'antigravity', 'google', 'openrouter'],
    },
    {
        id: 'invite',
        prompt: 'Help me invite a teammate to my workspace',
        panel: 'members',
        skippable: true,
    },
    {
        id: 'schedule',
        prompt: 'Schedule a recurring task for one of my coworkers',
    },
    { id: 'payment_method' },
]

export const NO_PROGRESS: GettingStartedProgress = { phone: null, first_agent: false, ai_provider: false, invite: false, schedule: false, payment_method: false }

// No card to add where nothing is sold.
export function stepsOf(progress: GettingStartedProgress): readonly GettingStartedStep[] {
    return GETTING_STARTED_STEPS.filter(step => progress[step.id] !== null && (BILLING_ENABLED || step.id !== 'payment_method'))
}

export function doneCount(progress: GettingStartedProgress): number {
    return stepsOf(progress).filter(step => progress[step.id]).length
}

export function nextStep(progress: GettingStartedProgress): GettingStartedStep | null {
    return stepsOf(progress).find(step => !progress[step.id]) ?? null
}

// What the trial days reward. The number only reaches its owner, so it is in the list without
// counting towards the workspace's days.
export function isComplete(progress: GettingStartedProgress): boolean {
    return stepsOf(progress).every(step => step.id === 'phone' || progress[step.id])
}

// The rows of `workspace_getting_started`: the workspace steps, the reservation of the trial days,
// and the owner's "Hide". The phone is read off `user_phones`, it has no row here.
export const GETTING_STARTED_ITEMS = ['first_agent', 'ai_provider', 'work_tool', 'invite', 'schedule', 'payment_method', 'reward', 'dismissed'] as const
export type GettingStartedItem = (typeof GETTING_STARTED_ITEMS)[number]

// `phone` is the status of the account looking at the list, null while it is not known yet.
export function progressOf(items: ReadonlySet<string>, phone: PhoneStatus | null, { sold = true }: { sold?: boolean } = {}): GettingStartedProgress {
    return {
        phone: phone === null || !PHONE_ENABLED || !sold ? null : isPhoneStepDone(phone),
        first_agent: items.has('first_agent'),
        ai_provider: items.has('ai_provider'),
        invite: items.has('invite'),
        schedule: items.has('schedule'),
        payment_method: sold ? items.has('payment_method') : null,
    }
}

// Days are only ever added to a running trial; once granted, the celebration outlives the trial.
export function rewardOf(items: ReadonlySet<string>, workspace: { subscription_status: string | null; trial_ends_at: string | null }): GettingStartedReward {
    if (items.has('reward')) return 'granted'
    return workspace.subscription_status === 'trialing' && workspace.trial_ends_at ? 'available' : null
}
