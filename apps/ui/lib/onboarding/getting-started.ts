// The checklist of a new workspace: the three actions that make a trial pay off, each worth a trial
// day, then the person's own phone number and mobile app. A step with a `panel` opens that settings
// dialog when clicked, the phone the account dialog, the mobile app its QR code, and any other hands
// its `prompt` to the Chief of Staff, who walks them through.

import { isPhoneStepDone, PHONE_ENABLED, type PhoneStatus } from '@rerun/cloud/phone'
import type { WorkspaceDialogPanel } from '@/lib/settings/panels'

export type GettingStartedStep = {
    id: 'ai_provider' | 'work_tool' | 'invite' | 'phone' | 'mobile_app'
    prompt?: string
    panel?: WorkspaceDialogPanel
    // Catalog provider ids, drawn with ProviderIcon.
    providers?: readonly string[]
    // Can be passed and counted as done: inviting nobody is a fine answer for someone who works alone.
    skippable?: boolean
}

export type GettingStartedStepId = GettingStartedStep['id']

// The actions worth a day each, in the order the list asks for them.
export const REWARDED_STEPS = ['ai_provider', 'work_tool', 'invite'] as const
export type RewardedStepId = (typeof REWARDED_STEPS)[number]

export const DAYS_PER_STEP = 1

// `phone` is null where no number is ever asked (a self-hosted install, a workspace an organization
// runs) and while it is not read yet; `mobile_app` while it is not known whether this person has
// opened the app on a phone.
export type GettingStartedProgress = Record<RewardedStepId, boolean> & { phone: boolean | null; mobile_app: boolean | null }

// Per rewarded step: its day is still to win, it was added, or there is none (not a trial, the
// ceiling reached, a workspace that already had the former three days for finishing the list).
export type StepReward = 'available' | 'granted' | null
export type GettingStartedRewards = Record<RewardedStepId, StepReward>

export type GettingStartedState = { progress: GettingStartedProgress; rewards: GettingStartedRewards }

export const GETTING_STARTED_STEPS: readonly GettingStartedStep[] = [
    {
        id: 'ai_provider',
        prompt: 'Help me connect my Claude, ChatGPT, SuperGrok, Google AI or Kimi Code subscription, or an API key',
        panel: 'ai_providers',
        providers: ['anthropic', 'openai', 'grok', 'antigravity', 'kimi', 'google', 'openrouter'],
    },
    {
        id: 'work_tool',
        prompt: 'Help me connect a work tool to my coworker, like LinkedIn, WhatsApp or Gmail',
    },
    {
        id: 'invite',
        prompt: 'Help me invite a teammate to my workspace',
        panel: 'members',
        skippable: true,
    },
    { id: 'phone' },
    { id: 'mobile_app' },
]

export const NO_PROGRESS: GettingStartedProgress = { ai_provider: false, work_tool: false, invite: false, phone: null, mobile_app: null }

export const NO_REWARDS: GettingStartedRewards = { ai_provider: null, work_tool: null, invite: null }

export function stepsOf(progress: GettingStartedProgress): readonly GettingStartedStep[] {
    return GETTING_STARTED_STEPS.filter(step => progress[step.id] !== null)
}

export function doneCount(progress: GettingStartedProgress): number {
    return stepsOf(progress).filter(step => progress[step.id]).length
}

export function nextStep(progress: GettingStartedProgress): GettingStartedStep | null {
    return stepsOf(progress).find(step => !progress[step.id]) ?? null
}

export function isComplete(progress: GettingStartedProgress): boolean {
    return stepsOf(progress).every(step => progress[step.id])
}

export function isRewardedStep(id: string): id is RewardedStepId {
    return (REWARDED_STEPS as readonly string[]).includes(id)
}

// The row that claims the day of a step, written before Stripe is asked to add it.
export function rewardItemOf(step: RewardedStepId): `reward_${RewardedStepId}` {
    return `reward_${step}`
}

// The rows of `workspace_getting_started`: the workspace steps, the claim of each step's day, the
// former claim of three days for the whole list (`reward`), and the owner's "Hide". The phone and the
// mobile app are the person's, read elsewhere. `first_agent`, `schedule` and `payment_method` are
// still written, for the Chief of Staff and the prompt that follows the first coworker.
export const GETTING_STARTED_ITEMS = [
    'first_agent',
    'ai_provider',
    'work_tool',
    'invite',
    'schedule',
    'payment_method',
    'reward',
    'reward_ai_provider',
    'reward_work_tool',
    'reward_invite',
    'dismissed',
] as const
export type GettingStartedItem = (typeof GETTING_STARTED_ITEMS)[number]

// `phone` is the status of the account looking at the list, null while it is not known yet.
export function progressOf(items: ReadonlySet<string>, phone: PhoneStatus | null, { sold = true, mobileApp = null }: { sold?: boolean; mobileApp?: boolean | null } = {}): GettingStartedProgress {
    return {
        ai_provider: items.has('ai_provider'),
        work_tool: items.has('work_tool'),
        invite: items.has('invite'),
        phone: phone === null || !PHONE_ENABLED || !sold ? null : isPhoneStepDone(phone),
        mobile_app: mobileApp,
    }
}

// A day is only ever added to a running trial, under the ceiling every extension shares (`room`: how
// many days still fit, handed out in the order of the list). Once added, a day stays shown as added
// after the trial converted.
export function rewardsOf(items: ReadonlySet<string>, trial: { running: boolean; room: number }): GettingStartedRewards {
    const rewards: GettingStartedRewards = { ...NO_REWARDS }
    let room = items.has('reward') || !trial.running ? 0 : trial.room
    for (const step of REWARDED_STEPS) {
        if (items.has(rewardItemOf(step))) rewards[step] = 'granted'
        else if (room > 0) {
            rewards[step] = 'available'
            room -= DAYS_PER_STEP
        }
    }
    return rewards
}
